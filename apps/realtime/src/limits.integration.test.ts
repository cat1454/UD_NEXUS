// Giới hạn sự kiện và số kết nối trên máy chủ thật (T-502): vượt ngưỡng thì báo lỗi rõ, đóng bớt thì vào lại được.
import { DROP_EVENTS, DROP_NAMESPACE, type SocketErrorBody } from "@ud-nexus/core";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_CONNECTION_LIMIT } from "./connection-limit";
import { EVENT_LIMIT } from "./event-limit";
import { HANDSHAKE_ERROR } from "./session-auth";
import {
  connect,
  connectOutcome,
  createSession,
  disconnectAll,
  startNode,
  stopNode,
  type RunningNode,
} from "./testing/harness";

let db: TestDatabase;
let node: RunningNode;
const lines: string[] = [];

beforeAll(async () => {
  db = await createTestDatabase("realtime_limits");
  node = await startNode(db.prisma, { writeLog: (_level, line) => lines.push(line) });
});
beforeEach(() => {
  lines.length = 0;
});
afterEach(disconnectAll);
afterAll(async () => {
  await stopNode(node);
  await db?.drop();
});

describe("giới hạn sự kiện của một kết nối", () => {
  it("vượt ngưỡng thì ack RATE_LIMITED kèm thời gian chờ và chỉ ghi log một lần", async () => {
    const { token } = await createSession(db.prisma);
    const socket = connect(node, { token, namespace: DROP_NAMESPACE });
    expect(await connectOutcome(socket)).toBe("connected");

    const replies = (await Promise.all(
      Array.from({ length: EVENT_LIMIT + 5 }, () =>
        socket.timeout(5_000).emitWithAck(DROP_EVENTS.joinRoom, { roomId: "không-hợp-lệ" }),
      ),
    )) as SocketErrorBody[];

    const limited = replies.filter((reply) => reply.errorCode === "RATE_LIMITED");
    expect(limited).toHaveLength(5);
    expect(limited[0]?.details?.retryAfterSeconds).toBeGreaterThan(0);
    expect(lines.filter((line) => line.includes("RATE_LIMITED"))).toHaveLength(1);
  });
});

describe("giới hạn số kết nối của một tài khoản", () => {
  it("bắt tay cùng lúc cũng không vượt mức; đóng một kết nối thì vào lại được", async () => {
    const { token } = await createSession(db.prisma);
    const other = await createSession(db.prisma);
    const open = () => connect(node, { token, namespace: DROP_NAMESPACE });

    const sockets = Array.from({ length: DEFAULT_CONNECTION_LIMIT + 2 }, open);
    const outcomes = await Promise.all(sockets.map(connectOutcome));

    expect(outcomes.filter((outcome) => outcome === "connected")).toHaveLength(
      DEFAULT_CONNECTION_LIMIT,
    );
    expect(
      outcomes.filter((outcome) => outcome === HANDSHAKE_ERROR.tooManyConnections),
    ).toHaveLength(2);
    const stranger = connect(node, { token: other.token, namespace: DROP_NAMESPACE });
    expect(await connectOutcome(stranger)).toBe("connected");

    sockets.find((socket) => socket.connected)?.disconnect();
    await vi.waitFor(async () => expect(await connectOutcome(open())).toBe("connected"));
  });
});
