// Kênh kết nối 7 ngày (N04, QT1, QT5, QT11, QT12, T-100): thời hạn đúng 7 ngày và dịch vụ gửi tin.
import { describe, expect, it } from "vitest";

import { ApiError } from "../api/errors";
import { savedConnectionExpiresAt } from "../drop/choice";

import {
  createSavedClaimPorts,
  effectiveSavedStatus,
  newUuidV7,
  savedStatusPayload,
  sendSavedConnectionMessage,
  type NewSavedMessage,
  type SavedConnectionAccess,
  type SavedMessagePorts,
  type SavedSender,
} from "./saved";

const CREATED = new Date("2026-12-20T13:10:00.000Z");
const EXPIRES = savedConnectionExpiresAt(CREATED);
const ms = (d: Date, delta: number) => new Date(d.getTime() + delta);

describe("effectiveSavedStatus: đúng 7 ngày", () => {
  it("OPEN tới trước mốc 1 ms, EXPIRED từ đúng mốc", () => {
    const connection = { status: "OPEN", expiresAt: EXPIRES };
    expect(EXPIRES.getTime() - CREATED.getTime()).toBe(7 * 24 * 3600_000);
    expect(effectiveSavedStatus(connection, ms(EXPIRES, -1))).toBe("OPEN");
    expect(effectiveSavedStatus(connection, EXPIRES)).toBe("EXPIRED");
    expect(effectiveSavedStatus(connection, ms(EXPIRES, 1))).toBe("EXPIRED");
  });
  it("CLOSED và EXPIRED đã ghi giữ nguyên, không sống lại", () => {
    expect(effectiveSavedStatus({ status: "CLOSED", expiresAt: EXPIRES }, CREATED)).toBe("CLOSED");
    expect(effectiveSavedStatus({ status: "EXPIRED", expiresAt: EXPIRES }, CREATED)).toBe(
      "EXPIRED",
    );
  });
  it("payload WS-16 không lộ danh tính", () => {
    expect(savedStatusPayload("c", { status: "OPEN", expiresAt: EXPIRES }, CREATED)).toEqual({
      channelType: "SAVED",
      channelId: "c",
      status: "OPEN",
      expiresAt: EXPIRES.toISOString(),
      choiceDeadlineAt: null,
      revealed: false,
    });
  });
});

function makePorts(
  over: {
    access?: SavedConnectionAccess | null;
    sender?: Partial<SavedSender>;
    claimSendSlot?: (userId: string, connectionId: string, clientMsgId: string) => Promise<boolean>;
  } = {},
) {
  const stored = new Map<string, NewSavedMessage>();
  const reserved = new Map<string, string>();
  let seq = 0;
  const access: SavedConnectionAccess | null =
    over.access === undefined
      ? {
          connectionId: "c1",
          participantId: "p1",
          alias: "Cú Công nghệ",
          status: "OPEN",
          expiresAt: EXPIRES,
        }
      : over.access;
  const ports: SavedMessagePorts = {
    findAccess: () => Promise.resolve(access),
    findSender: () =>
      Promise.resolve({
        accountStatus: "ACTIVE",
        anonRestrictedUntil: null,
        hasChatConsent: true,
        ...over.sender,
      }),
    findReservedMessageId: (_u, _c, client) => Promise.resolve(reserved.get(client) ?? null),
    hasMessage: (id) => Promise.resolve(stored.has(id)),
    claimSendSlot: over.claimSendSlot ?? (() => Promise.resolve(true)),
    claimMessageId: (_u, _c, client) => {
      const id = reserved.get(client) ?? `m${++seq}`;
      reserved.set(client, id);
      return Promise.resolve(id);
    },
    createMessage: (m) => {
      if (stored.has(m.id)) return Promise.resolve(false);
      stored.set(m.id, m);
      return Promise.resolve(true);
    },
  };
  return { ports, stored };
}
const send = (ports: SavedMessagePorts, at: Date, text = "Chào bạn", clientMsgId = "k1") =>
  sendSavedConnectionMessage(ports, { channelId: "c1", userId: "u1", clientMsgId, text, now: at });
const code = (p: Promise<unknown>) =>
  p.then(
    () => "OK",
    (e: unknown) => (e instanceof ApiError ? e.errorCode : "OTHER"),
  );

describe("sendSavedConnectionMessage", () => {
  it("gửi được ngay trước mốc 7 ngày, bị từ chối đúng mốc dù Worker chưa đổi trạng thái", async () => {
    const { ports, stored } = makePorts();
    expect(await code(send(ports, ms(EXPIRES, -1)))).toBe("OK");
    expect(await code(send(ports, EXPIRES, "tin nữa", "k2"))).toBe("CONNECTION_NOT_OPEN");
    expect(stored.size).toBe(1);
  });
  it("kênh đã đóng thì CONNECTION_NOT_OPEN", async () => {
    const { ports } = makePorts({
      access: {
        connectionId: "c1",
        participantId: "p1",
        alias: "A",
        status: "CLOSED",
        expiresAt: EXPIRES,
      },
    });
    expect(await code(send(ports, CREATED))).toBe("CONNECTION_NOT_OPEN");
  });
  it("người ngoài kênh nhận NOT_FOUND", async () => {
    const { ports } = makePorts({ access: null });
    expect(await code(send(ports, CREATED))).toBe("NOT_FOUND");
  });
  it("trả bí danh, lưu hạn xóa 90 ngày, payload không có userId", async () => {
    const { ports, stored } = makePorts();
    const result = await send(ports, CREATED);
    expect(result.payload).toMatchObject({
      channelType: "SAVED",
      alias: "Cú Công nghệ",
      text: "Chào bạn",
    });
    expect(JSON.stringify(result.payload)).not.toContain("u1");
    const [saved] = [...stored.values()];
    expect(saved?.purgeAfter.getTime()).toBe(CREATED.getTime() + 90 * 24 * 3600_000);
  });
  it("gửi lại cùng clientMsgId trả messageId cũ, không phát lại, không nhân bản; kể cả sau khi hết hạn", async () => {
    const { ports, stored } = makePorts();
    const first = await send(ports, CREATED);
    const again = await send(ports, ms(EXPIRES, 5));
    expect(again).toEqual({ messageId: first.messageId, payload: null });
    expect(stored.size).toBe(1);
  });
  it("chặn thông tin liên hệ (QT5) bằng CONTENT_FILTERED, không lưu", async () => {
    const { ports, stored } = makePorts();
    expect(await code(send(ports, CREATED, "gọi mình 0905123456"))).toBe("CONTENT_FILTERED");
    expect(stored.size).toBe(0);
  });
  it("tài khoản bị hạn chế ẩn danh hoặc chưa chấp thuận CHAT_HISTORY không gửi được", async () => {
    const restricted = makePorts({
      sender: { accountStatus: "ANON_RESTRICTED", anonRestrictedUntil: ms(CREATED, 1000) },
    });
    expect(await code(send(restricted.ports, CREATED))).toBe("ANON_RESTRICTED");
    const noConsent = makePorts({ sender: { hasChatConsent: false } });
    expect(await code(send(noConsent.ports, CREATED))).toBe("CONSENT_REQUIRED");
  });
  it("chặn vượt quá 1 tin/giây bằng RATE_LIMITED nhưng vẫn cho gửi lại cùng clientMsgId", async () => {
    let slotOwner: string | null = null;
    const { ports, stored } = makePorts({
      claimSendSlot: (_u, _channel, client) => {
        if (slotOwner === null) {
          slotOwner = client;
          return Promise.resolve(true);
        }
        return Promise.resolve(slotOwner === client);
      },
    });
    expect(await code(send(ports, CREATED, "Tin 1", "k1"))).toBe("OK");
    expect(await code(send(ports, CREATED, "Tin 2", "k2"))).toBe("RATE_LIMITED");
    expect((await send(ports, CREATED, "Tin 1", "k1")).payload).toBeNull();
    expect(stored.size).toBe(1);
  });
});

describe("createSavedClaimPorts và newUuidV7", () => {
  it("UUIDv7 đúng phiên bản và mang mốc thời gian", () => {
    const id = newUuidV7(CREATED);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(parseInt(id.replace(/-/g, "").slice(0, 12), 16)).toBe(CREATED.getTime());
  });
  it("cùng clientMsgId luôn nhận cùng messageId, kể cả khi đề xuất khác nhau", async () => {
    const store = new Map<string, string>();
    const redis = {
      get: (key: string) => Promise.resolve(store.get(key) ?? null),
      set: (key: string, value: string) => {
        if (store.has(key)) return Promise.resolve(null);
        store.set(key, value);
        return Promise.resolve("OK" as const);
      },
    };
    let n = 0;
    const ports = createSavedClaimPorts(redis, () => `id-${++n}`);
    const [a, b] = await Promise.all([
      ports.claimMessageId("u", "c", "k", CREATED),
      ports.claimMessageId("u", "c", "k", CREATED),
    ]);
    expect(a).toBe(b);
    expect(await ports.findReservedMessageId("u", "c", "k")).toBe(a);
    expect(await ports.findReservedMessageId("u", "c", "other")).toBeNull();
    expect(await ports.claimSendSlot("u", "c1", "K1")).toBe(true);
    expect(await ports.claimSendSlot("u", "c1", "k1")).toBe(true);
    expect(await ports.claimSendSlot("u", "c2", "k1")).toBe(false);
    expect(await ports.claimSendSlot("u", "c1", "k2")).toBe(false);
  });
});
