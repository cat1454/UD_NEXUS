// Bộ lưu trữ khóa chỉnh sửa theo trường trên Redis (QT7, API-29, API-30, API-31, WS-19, T-055, T-056).
// Dùng chung giữa Web (REST) và Realtime (heartbeat WS-19) nên nằm ở core; chỉ cần client có `eval`.
// Lua script nguyên tử với TTL 60 giây trên khóa `submission:field_lock:{submissionId}:{fieldKey}`
// và tập chỉ mục `submission:field_locks:{submissionId}` để liệt kê khóa đang hiệu lực trong 1 lần gọi.
// Chủ khóa là NGƯỜI DÙNG (hợp đồng API-30/31), không phải tab: hai tab của cùng người dùng chia sẻ khóa.
import {
  SUBMISSION_FIELD_LOCK_TTL_SECONDS,
  submissionFieldLockKey,
  submissionFieldLockKeyPrefix,
  submissionFieldLocksIndexKey,
} from "./draft";

/** Phần tối thiểu của client Redis (ioredis thỏa mãn) để core không phụ thuộc thư viện. */
export interface RedisEvalClient {
  eval(script: string, numKeys: number, ...args: string[]): Promise<unknown>;
}

const MS_PER_SECOND = 1000;
const INDEX_SAFETY_TTL_MS = 24 * 60 * 60 * 1000;

export interface ActiveFieldLock {
  readonly fieldKey: string;
  readonly lockedByUserId: string;
  readonly lockedBy: string;
  readonly expiresAt: string;
}

export type AcquireFieldLockResult =
  | { readonly acquired: true; readonly lock: ActiveFieldLock }
  | { readonly acquired: false; readonly lock: ActiveFieldLock };

export type ReleaseFieldLockResult = "RETAINED" | "RELEASED" | "NOT_FOUND" | "NOT_OWNER";

export type RenewFieldLockResult =
  | { readonly status: "RENEWED"; readonly lock: ActiveFieldLock }
  | { readonly status: "NOT_FOUND" }
  | { readonly status: "NOT_OWNER" };

export interface SubmissionFieldLockStore {
  acquireOrRenew(input: {
    readonly submissionId: string;
    readonly fieldKey: string;
    readonly userId: string;
    readonly editorId?: string | undefined;
    readonly userName: string;
    readonly now: Date;
  }): Promise<AcquireFieldLockResult>;
  release(input: {
    readonly submissionId: string;
    readonly fieldKey: string;
    readonly userId: string;
    readonly editorId?: string | undefined;
  }): Promise<ReleaseFieldLockResult>;
  listActive(submissionId: string, now: Date): Promise<readonly ActiveFieldLock[]>;
}

/** Kho khóa có thêm gia hạn riêng cho heartbeat WS-19 (Realtime). */
export interface RenewableFieldLockStore extends SubmissionFieldLockStore {
  /**
   * Chỉ gia hạn khóa người gọi đang giữ (heartbeat WS-19). Khóa đã hết hạn hoặc sang người khác thì
   * không tự giành lại, để việc giữ khóa luôn qua API-30 (kiểm hạn nộp, trạng thái bài nộp).
   */
  renew(input: {
    readonly submissionId: string;
    readonly fieldKey: string;
    readonly userId: string;
    readonly editorId?: string | undefined;
    readonly now: Date;
  }): Promise<RenewFieldLockResult>;
}

const LEASES = `
local function activeLeases(key)
  local t = redis.call("TIME")
  local ms = t[1] * 1000 + math.floor(t[2] / 1000)
  local count, latest = 0, ms
  for _, field in ipairs(redis.call("HKEYS", key)) do
    if string.sub(field, 1, 4) == "tab:" then
      local expires = tonumber(redis.call("HGET", key, field))
      if expires <= ms then
        redis.call("HDEL", key, field)
      else
        count = count + 1
        latest = math.max(latest, expires)
      end
    end
  end
  return ms, count, latest
end
`;

const ACQUIRE_FIELD_LOCK_LUA = `${LEASES}
local lockKey = KEYS[1]
local indexKey = KEYS[2]
local fieldKey = ARGV[1]
local userId = ARGV[2]
local userName = ARGV[3]
local ttlMs = tonumber(ARGV[4])
local nowMs = tonumber(ARGV[5])
local indexTtlMs = tonumber(ARGV[6])

local currentOwner = redis.call("HGET", lockKey, "userId")
if currentOwner ~= false and currentOwner ~= userId then
  local currentName = redis.call("HGET", lockKey, "userName") or ""
  local pttl = redis.call("PTTL", lockKey)
  if pttl <= 0 then pttl = ttlMs end
  return {0, currentOwner, currentName, tostring(nowMs + pttl)}
end

local tab = "tab:" .. ARGV[7]
local ms, count = activeLeases(lockKey)
if count >= 32 and redis.call("HEXISTS", lockKey, tab) == 0 then
  return {0, userId, userName, tostring(nowMs + ttlMs)}
end
redis.call("HSET", lockKey, tab, ms + ttlMs)
local expiresAtMs = nowMs + ttlMs
redis.call("HSET", lockKey, "userId", userId, "userName", userName, "expiresAtMs", tostring(expiresAtMs))
redis.call("PEXPIRE", lockKey, ttlMs)
redis.call("SADD", indexKey, fieldKey)
redis.call("PEXPIRE", indexKey, indexTtlMs)
return {1, userId, userName, tostring(expiresAtMs)}
`;

const RENEW_FIELD_LOCK_LUA = `${LEASES}
local lockKey = KEYS[1]
local indexKey = KEYS[2]
local fieldKey = ARGV[1]
local userId = ARGV[2]
local ttlMs = tonumber(ARGV[3])
local nowMs = tonumber(ARGV[4])
local indexTtlMs = tonumber(ARGV[5])

local currentOwner = redis.call("HGET", lockKey, "userId")
if currentOwner == false then
  return {0, "", "", "0"}
end
if currentOwner ~= userId then
  return {-1, currentOwner, "", "0"}
end

local tab = "tab:" .. ARGV[6]
local ms, count = activeLeases(lockKey)
if redis.call("HEXISTS", lockKey, tab) == 0 and not (ARGV[6] == "legacy" and count == 0) then
  return {0, "", "", "0"}
end
redis.call("HSET", lockKey, tab, ms + ttlMs)
local userName = redis.call("HGET", lockKey, "userName") or ""
local expiresAtMs = nowMs + ttlMs
redis.call("HSET", lockKey, "expiresAtMs", tostring(expiresAtMs))
redis.call("PEXPIRE", lockKey, ttlMs)
redis.call("SADD", indexKey, fieldKey)
redis.call("PEXPIRE", indexKey, indexTtlMs)
return {1, userId, userName, tostring(expiresAtMs)}
`;

const RELEASE_FIELD_LOCK_LUA = `${LEASES}
local lockKey = KEYS[1]
local indexKey = KEYS[2]
local fieldKey = ARGV[1]
local userId = ARGV[2]

local currentOwner = redis.call("HGET", lockKey, "userId")
if currentOwner == false then
  redis.call("SREM", indexKey, fieldKey)
  return 0
end
if currentOwner ~= userId then
  return -1
end

redis.call("HDEL", lockKey, "tab:" .. ARGV[3])
local ms, count, latest = activeLeases(lockKey)
if count > 0 then
  redis.call("PEXPIRE", lockKey, latest - ms)
  return 2
end
redis.call("DEL", lockKey)
redis.call("SREM", indexKey, fieldKey)
return 1
`;

const LIST_ACTIVE_LOCKS_LUA = `
local indexKey = KEYS[1]
local keyPrefix = ARGV[1]
local nowMs = tonumber(ARGV[2])
local members = redis.call("SMEMBERS", indexKey)
local result = {}

for _, fieldKey in ipairs(members) do
  local lockKey = keyPrefix .. fieldKey
  local pttl = redis.call("PTTL", lockKey)
  if pttl <= 0 then
    redis.call("SREM", indexKey, fieldKey)
  else
    local userId = redis.call("HGET", lockKey, "userId")
    local userName = redis.call("HGET", lockKey, "userName") or ""
    if userId == false then
      redis.call("SREM", indexKey, fieldKey)
    else
      table.insert(result, fieldKey)
      table.insert(result, userId)
      table.insert(result, userName)
      table.insert(result, tostring(nowMs + pttl))
    end
  end
end

return result
`;

export interface RedisFieldLockStoreOptions {
  readonly ttlMs?: number;
}

export function createRedisSubmissionFieldLockStore(
  redis: RedisEvalClient,
  options: RedisFieldLockStoreOptions = {},
): RenewableFieldLockStore {
  const ttlMs = options.ttlMs ?? SUBMISSION_FIELD_LOCK_TTL_SECONDS * MS_PER_SECOND;

  return {
    async acquireOrRenew(input) {
      const nowMs = input.now.getTime();
      const raw = (await redis.eval(
        ACQUIRE_FIELD_LOCK_LUA,
        2,
        submissionFieldLockKey(input.submissionId, input.fieldKey),
        submissionFieldLocksIndexKey(input.submissionId),
        input.fieldKey,
        input.userId,
        input.userName,
        String(ttlMs),
        String(nowMs),
        String(INDEX_SAFETY_TTL_MS),
        input.editorId ?? "legacy",
      )) as [number, string, string, string];

      const [ok, ownerId, ownerName, expiresAtMsRaw] = raw;
      const expiresAtMs = Number(expiresAtMsRaw);
      const lock: ActiveFieldLock = {
        fieldKey: input.fieldKey,
        lockedByUserId: ownerId,
        lockedBy: ownerName,
        expiresAt: new Date(
          Number.isFinite(expiresAtMs) ? expiresAtMs : nowMs + ttlMs,
        ).toISOString(),
      };
      return ok === 1 ? { acquired: true, lock } : { acquired: false, lock };
    },

    async renew(input) {
      const nowMs = input.now.getTime();
      const raw = (await redis.eval(
        RENEW_FIELD_LOCK_LUA,
        2,
        submissionFieldLockKey(input.submissionId, input.fieldKey),
        submissionFieldLocksIndexKey(input.submissionId),
        input.fieldKey,
        input.userId,
        String(ttlMs),
        String(nowMs),
        String(INDEX_SAFETY_TTL_MS),
        input.editorId ?? "legacy",
      )) as [number, string, string, string];
      const [code, ownerId, ownerName, expiresAtMsRaw] = raw;
      if (code === 0) return { status: "NOT_FOUND" };
      if (code !== 1) return { status: "NOT_OWNER" };
      const expiresAtMs = Number(expiresAtMsRaw);
      return {
        status: "RENEWED",
        lock: {
          fieldKey: input.fieldKey,
          lockedByUserId: ownerId,
          lockedBy: ownerName,
          expiresAt: new Date(
            Number.isFinite(expiresAtMs) ? expiresAtMs : nowMs + ttlMs,
          ).toISOString(),
        },
      };
    },

    async release(input) {
      const raw = Number(
        await redis.eval(
          RELEASE_FIELD_LOCK_LUA,
          2,
          submissionFieldLockKey(input.submissionId, input.fieldKey),
          submissionFieldLocksIndexKey(input.submissionId),
          input.fieldKey,
          input.userId,
          input.editorId ?? "legacy",
        ),
      );
      if (raw === 2) return "RETAINED";
      if (raw === 1) return "RELEASED";
      if (raw === -1) return "NOT_OWNER";
      return "NOT_FOUND";
    },

    async listActive(submissionId, now) {
      const nowMs = now.getTime();
      const raw = (await redis.eval(
        LIST_ACTIVE_LOCKS_LUA,
        1,
        submissionFieldLocksIndexKey(submissionId),
        submissionFieldLockKeyPrefix(submissionId),
        String(nowMs),
      )) as string[];

      const locks: ActiveFieldLock[] = [];
      for (let i = 0; i + 3 < raw.length; i += 4) {
        const fieldKey = raw[i] ?? "";
        const lockedByUserId = raw[i + 1] ?? "";
        const lockedBy = raw[i + 2] ?? "";
        const expiresAtMs = Number(raw[i + 3]);
        locks.push({
          fieldKey,
          lockedByUserId,
          lockedBy,
          expiresAt: new Date(
            Number.isFinite(expiresAtMs) ? expiresAtMs : nowMs + ttlMs,
          ).toISOString(),
        });
      }
      return locks.sort((a, b) => a.fieldKey.localeCompare(b.fieldKey));
    },
  };
}
