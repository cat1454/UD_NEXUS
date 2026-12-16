// Mã tương quan và log có cấu trúc qua bắt tay WebSocket (N13, QT12, T-082).
import {
  DROP_EVENTS,
  DROP_NAMESPACE,
  pseudonymizeUserId,
  type SocketErrorBody,
} from "@ud-nexus/core";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { vi, afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  EVENT_TIMEOUT_MS,
  connect,
  connectOutcome,
  createSession,
  disconnectAll,
  startNode,
  stopNode,
  type RunningNode,
} from "./testing/harness";

const KEY = "k".repeat(32);
const lines: { level: string; entry: Record<string, unknown>; raw: string }[] = [];

let db: TestDatabase;
let node: RunningNode;

beforeAll(async () => {
  db = await createTestDatabase("it_t082_rt");
  node = await startNode(db.prisma, {
    logHmacKey: KEY,
    writeLog: (level, raw) => lines.push({ level, entry: JSON.parse(raw) as never, raw }),
  });
});

afterEach(() => {
  disconnectAll();
  lines.length = 0;
});

afterAll(async () => {
  await stopNode(node);
  await db?.drop();
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("correlation ID xuyên bắt tay, ack lỗi và log", () => {
  it("dùng mã hợp lệ của client xuyên dòng log, socket.data và ack lỗi; không log định danh hay cookie", async () => {
    const { token, userId } = await createSession(db.prisma);
    const socket = connect(node, {
      token,
      correlationId: "trace-from-web-0001",
      namespace: DROP_NAMESPACE,
    });
    expect(await connectOutcome(socket)).toBe("connected");

    const ack = (await socket
      .timeout(EVENT_TIMEOUT_MS)
      .emitWithAck(DROP_EVENTS.joinRoom, { roomId: "không-hợp-lệ" })) as SocketErrorBody;
    socket.disconnect();
    await wait(100);

    expect(ack.correlationId).toBe("trace-from-web-0001");
    const handshake = lines.find((l) => l.entry.event === "handshake");
    expect(handshake?.entry).toMatchObject({
      service: "realtime",
      status: 200,
      correlationId: "trace-from-web-0001",
      level: "info",
      actor: pseudonymizeUserId(userId, KEY),
    });
    const message = lines.find((l) => l.entry.event === "message");
    expect(message?.entry).toMatchObject({
      service: "realtime",
      event: "message",
      operationId: DROP_EVENTS.joinRoom,
      status: 400,
      errorCode: "VALIDATION_ERROR",
      level: "warn",
      correlationId: "trace-from-web-0001",
      actor: pseudonymizeUserId(userId, KEY),
    });
    expect(lines.some((l) => l.entry.event === "disconnect")).toBe(true);
    expect(new Set(lines.map((l) => l.entry.correlationId))).toEqual(
      new Set(["trace-from-web-0001"]),
    );
    for (const { raw } of lines) {
      expect(raw).not.toContain(userId);
      expect(raw).not.toContain(token);
      expect(raw).not.toMatch(/@vku\.udn\.vn|cookie/i);
    }
  });

  it("dùng nhãn cố định cho sự kiện lạ trên namespace gốc", async () => {
    const { token } = await createSession(db.prisma);
    const socket = connect(node, { token });
    expect(await connectOutcome(socket)).toBe("connected");
    socket.emit("private@example.test");
    await vi.waitFor(() =>
      expect(lines.find((l) => l.entry.event === "message")?.entry).toMatchObject({
        operationId: "unknown",
        status: 400,
      }),
    );
    expect(JSON.stringify(lines)).not.toContain("private@example.test");
  });
  it.each(["x y z 12345", "bad\nid-12345678", "short", "a".repeat(200)])(
    "cấp mã mới khi mã của client không hợp lệ (%j)",
    async (bad) => {
      const { token } = await createSession(db.prisma);
      const socket = connect(node, { token, correlationId: bad });
      expect(await connectOutcome(socket)).toBe("connected");
      await wait(50);

      const handshake = lines.find((l) => l.entry.event === "handshake");
      expect(handshake?.entry.correlationId).toMatch(/^[0-9a-f-]{36}$/);
      expect(handshake?.raw).not.toContain(JSON.stringify(bad).slice(1, -1));
    },
  );

  it("bắt tay bị từ chối ghi cảnh báo 401 mà không có actor", async () => {
    const socket = connect(node, { token: "token-khong-ton-tai" });
    await connectOutcome(socket);

    const handshake = lines.find((l) => l.entry.event === "handshake");
    expect(handshake?.level).toBe("warn");
    expect(handshake?.entry).toMatchObject({ status: 401 });
    expect(handshake?.entry.actor).toBeUndefined();
  });

  it("không có LOG_HMAC_KEY thì log bỏ actor thay vì ghi định danh thật", async () => {
    const quiet: string[] = [];
    const keyless = await startNode(db.prisma, { writeLog: (_level, raw) => quiet.push(raw) });
    try {
      const { token, userId } = await createSession(db.prisma);
      await connectOutcome(connect(keyless, { token }));
      await wait(50);

      expect(quiet.length).toBeGreaterThan(0);
      expect(quiet.join("\n")).not.toContain(userId);
      expect(quiet.every((raw) => !("actor" in (JSON.parse(raw) as object)))).toBe(true);
    } finally {
      await stopNode(keyless);
    }
  });
});
