// Chống gửi trùng khi Redis hoặc CSDL lỗi giữa chừng: dùng Redis và kho giả để chèn lỗi đúng chỗ.
import { randomUUID } from "node:crypto";

import type { Redis } from "ioredis";
import { describe, expect, it } from "vitest";

import { sendDropMessage, type SendMessageDeps } from "./send-message";
import type { DropStore, NewDropMessage } from "./store";

const MS_PER_SECOND = 1000;
const PAST_SHORT_CLAIM_MS = 31 * MS_PER_SECOND;

function createFakeDeps() {
  const clock = { now: new Date("2026-01-01T00:00:00Z") };
  const keys = new Map<string, { value: string; expiresAt: number }>();
  const rows = new Map<string, NewDropMessage>();
  const faults = { redisWrites: false, insert: false, breakRedisAfterInsert: false };

  const read = (key: string): string | null => {
    const entry = keys.get(key);
    return entry !== undefined && entry.expiresAt > clock.now.getTime() ? entry.value : null;
  };
  const redis = {
    get: (key: string) => Promise.resolve(read(key)),
    set: (key: string, value: string, ...options: (string | number)[]) => {
      if (faults.redisWrites) return Promise.reject(new Error("Redis lỗi"));
      const previous = read(key);
      const wantsPrevious = options.includes("GET");
      if (options.includes("NX") && previous !== null) {
        return Promise.resolve(wantsPrevious ? previous : null);
      }
      const unit = options.includes("EX") ? MS_PER_SECOND : 1;
      const ttl = Number(options.find((option) => typeof option === "number")) * unit;
      keys.set(key, { value, expiresAt: clock.now.getTime() + ttl });
      return Promise.resolve(wantsPrevious ? previous : "OK");
    },
    del: (key: string) => Promise.resolve(Number(keys.delete(key))),
    // Cùng ngữ nghĩa với CLAIM_MESSAGE_SCRIPT; bản Lua thật chạy ở test tích hợp.
    eval: (
      _script: string,
      _numKeys: number,
      idemKey: string,
      rateKey: string,
      candidate: string,
      ttlSeconds: number,
      windowMs: number,
    ) => {
      if (faults.redisWrites) return Promise.reject(new Error("Redis lỗi"));
      const existing = read(idemKey);
      if (existing !== null) return Promise.resolve(["DUPLICATE", existing]);
      if (read(rateKey) !== null) return Promise.resolve(["RATE_LIMITED"]);
      const at = clock.now.getTime();
      keys.set(rateKey, { value: "1", expiresAt: at + windowMs });
      keys.set(idemKey, { value: candidate, expiresAt: at + ttlSeconds * MS_PER_SECOND });
      return Promise.resolve(["NEW", candidate]);
    },
  } as unknown as Redis;

  const store = {
    findMembership: () =>
      Promise.resolve({
        participantId: randomUUID(),
        disconnectedAt: null,
        hasJoined: true,
        alias: "Cú Công nghệ",
        room: {
          status: "DISCUSSING",
          discussionEndsAt: new Date("2026-01-01T00:08:00Z"),
          choiceEndsAt: new Date("2026-01-01T00:09:30Z"),
          closedAt: null,
        },
      }),
    findSender: () =>
      Promise.resolve({
        accountStatus: "ACTIVE",
        anonRestrictedUntil: null,
        hasChatConsent: true,
      }),
    hasMessage: (id: string) => Promise.resolve(rows.has(id)),
    createMessage: (message: NewDropMessage) => {
      if (faults.insert) return Promise.reject(new Error("CSDL lỗi"));
      const id = message.id ?? randomUUID();
      if (rows.has(id)) return Promise.resolve(false);
      rows.set(id, message);
      if (faults.breakRedisAfterInsert) faults.redisWrites = true;
      return Promise.resolve(true);
    },
  } as unknown as DropStore;

  const deps: SendMessageDeps = {
    store,
    redis,
    now: () => clock.now,
    logger: { error: () => undefined },
  };
  const later = (ms: number) => {
    clock.now = new Date(clock.now.getTime() + ms);
  };
  return { deps, rows, faults, later };
}

const input = () => ({ roomId: randomUUID(), clientMsgId: randomUUID(), text: "chào bạn" });

describe("sendDropMessage chống gửi trùng", () => {
  it("Redis lỗi ngay sau khi lưu: gửi lại muộn vẫn nhận messageId cũ, không nhân bản", async () => {
    const { deps, rows, faults, later } = createFakeDeps();
    const userId = randomUUID();
    const message = input();
    faults.breakRedisAfterInsert = true;

    const first = await sendDropMessage(deps, userId, message);
    faults.breakRedisAfterInsert = false;
    faults.redisWrites = false;
    later(PAST_SHORT_CLAIM_MS);
    const again = await sendDropMessage(deps, userId, message);

    expect(rows.size).toBe(1);
    expect(again).toEqual({ messageId: first.messageId, payload: null });
  });

  it("lưu lỗi thì gửi lại cùng clientMsgId vẫn lưu được và phát cho phòng", async () => {
    const { deps, rows, faults, later } = createFakeDeps();
    const userId = randomUUID();
    const message = input();
    faults.insert = true;
    await expect(sendDropMessage(deps, userId, message)).rejects.toThrow("CSDL lỗi");

    faults.insert = false;
    later(MS_PER_SECOND);
    const sent = await sendDropMessage(deps, userId, message);

    expect(rows.size).toBe(1);
    expect(sent.payload).toMatchObject({ messageId: sent.messageId, text: "chào bạn" });
  });

  it("hai lượt đồng thời cùng clientMsgId đều nhận cùng messageId, chỉ phát một lần (WS-04)", async () => {
    const { deps, rows } = createFakeDeps();
    const userId = randomUUID();
    const message = input();

    const replies = await Promise.all([
      sendDropMessage(deps, userId, message),
      sendDropMessage(deps, userId, message),
    ]);

    expect(rows.size).toBe(1);
    expect(replies[0].messageId).toBe(replies[1].messageId);
    expect(replies.filter((reply) => reply.payload !== null)).toHaveLength(1);
  });

  it("tin khác trong cùng giây vẫn bị giới hạn, lượt bị chặn không giữ messageId", async () => {
    const { deps, rows, later } = createFakeDeps();
    const userId = randomUUID();
    const roomId = randomUUID();
    const second = { ...input(), roomId };

    await sendDropMessage(deps, userId, { ...input(), roomId });
    await expect(sendDropMessage(deps, userId, second)).rejects.toMatchObject({
      errorCode: "RATE_LIMITED",
    });
    // Gửi lại tin vừa bị chặn trong cùng giây vẫn bị chặn: không lọt qua đường gửi trùng.
    await expect(sendDropMessage(deps, userId, second)).rejects.toMatchObject({
      errorCode: "RATE_LIMITED",
    });
    later(MS_PER_SECOND);
    const sent = await sendDropMessage(deps, userId, second);

    expect(rows.size).toBe(2);
    expect(sent.payload).not.toBeNull();
  });

  it("tin mới có khóa chính UUIDv7 theo quy ước CSDL", async () => {
    const { deps } = createFakeDeps();

    const { messageId } = await sendDropMessage(deps, randomUUID(), input());

    expect(messageId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
  });
});
