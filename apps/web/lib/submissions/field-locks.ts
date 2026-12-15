// Bộ lưu trữ khóa chỉnh sửa theo trường trên Redis (QT7, API-28, API-29, API-30, API-31, T-055).
// Dùng Lua script nguyên tử với TTL 60 giây trên hash `submission:field_lock:{submissionId}:{fieldKey}`
// và tập chỉ mục `submission:field_locks:{submissionId}` để liệt kê khóa đang hiệu lực trong 1 lần gọi.
// Bố cục khóa và interface được giữ ổn định để T-056 (/editor Socket.IO heartbeat & WS-20) dùng chung.
import {
  SUBMISSION_FIELD_LOCK_TTL_SECONDS,
  submissionFieldLockKey,
  submissionFieldLockKeyPrefix,
  submissionFieldLocksIndexKey,
} from "@ud-nexus/core";
import type Redis from "ioredis";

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

export type ReleaseFieldLockResult = "RELEASED" | "NOT_FOUND" | "NOT_OWNER";

export interface SubmissionFieldLockStore {
  acquireOrRenew(input: {
    readonly submissionId: string;
    readonly fieldKey: string;
    readonly userId: string;
    readonly userName: string;
    readonly now: Date;
  }): Promise<AcquireFieldLockResult>;
  release(input: {
    readonly submissionId: string;
    readonly fieldKey: string;
    readonly userId: string;
  }): Promise<ReleaseFieldLockResult>;
  listActive(submissionId: string, now: Date): Promise<readonly ActiveFieldLock[]>;
}

const ACQUIRE_FIELD_LOCK_LUA = `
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

local expiresAtMs = nowMs + ttlMs
redis.call("HSET", lockKey, "userId", userId, "userName", userName, "expiresAtMs", tostring(expiresAtMs))
redis.call("PEXPIRE", lockKey, ttlMs)
redis.call("SADD", indexKey, fieldKey)
redis.call("PEXPIRE", indexKey, indexTtlMs)
return {1, userId, userName, tostring(expiresAtMs)}
`;

const RELEASE_FIELD_LOCK_LUA = `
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
  redis: Redis,
  options: RedisFieldLockStoreOptions = {},
): SubmissionFieldLockStore {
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

    async release(input) {
      const raw = Number(
        await redis.eval(
          RELEASE_FIELD_LOCK_LUA,
          2,
          submissionFieldLockKey(input.submissionId, input.fieldKey),
          submissionFieldLocksIndexKey(input.submissionId),
          input.fieldKey,
          input.userId,
        ),
      );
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
