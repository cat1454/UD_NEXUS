// Hai tiến trình Realtime chung một Redis và một CSDL (T-030): phòng được chia sẻ qua Redis adapter,
// kết nối không có phiên hợp lệ bị từ chối khi bắt tay.
import {
  USER_SUSPENDED_CHANNEL,
  checkReadiness,
  userSuspendedMessage,
  type AccessRule,
} from "@ud-nexus/core";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { authorizeSocket } from "./access";
import { userRoom } from "./server";
import { HANDSHAKE_ERROR } from "./session-auth";
import { createPrismaSessionLookup } from "./session-lookup";
import {
  HOUR_MS,
  connect,
  connectOutcome,
  createSession as createSessionIn,
  disconnectAll,
  nextEvent,
  readRedisUrlForTest,
  startNode as startNodeOn,
  stopNode,
  waitForAdapterSubscribers,
  type NodeOverrides,
  type RunningNode,
  type SessionOverrides,
} from "./testing/harness";

let db: TestDatabase;
let nodeA: RunningNode;
let nodeB: RunningNode;

const startNode = (overrides?: NodeOverrides) => startNodeOn(db.prisma, overrides);
const createSession = (overrides?: SessionOverrides) => createSessionIn(db.prisma, overrides);

beforeAll(async () => {
  db = await createTestDatabase("realtime");
  nodeA = await startNode();
  nodeB = await startNode();
  await waitForAdapterSubscribers(nodeA.redis[0]!, 2);
});

afterEach(disconnectAll);

afterAll(async () => {
  await stopNode(nodeA);
  await stopNode(nodeB);
  await db?.drop();
});

describe("Redis adapter: hai tiến trình chia sẻ phòng", () => {
  it("tiến trình B gửi vào phòng của người dùng đang nối với tiến trình A", async () => {
    const { userId, token } = await createSession();
    const socket = connect(nodeA, { token });
    expect(await connectOutcome(socket)).toBe("connected");

    const received = nextEvent<{ text: string }>(socket, "ping");
    nodeB.server.io.to(userRoom(userId)).emit("ping", { text: "từ tiến trình B" });

    expect(await received).toEqual({ text: "từ tiến trình B" });
  });

  it("tiến trình B thấy socket ở tiến trình A trong cùng phòng", async () => {
    const { userId, token } = await createSession();
    const socket = connect(nodeA, { token });
    expect(await connectOutcome(socket)).toBe("connected");

    const sockets = await nodeB.server.io.in(userRoom(userId)).fetchSockets();

    expect(sockets.map((remote) => remote.id)).toEqual([socket.id]);
    expect(sockets[0]?.data.userId).toBe(userId);
  });
});

describe("xác thực cookie phiên khi bắt tay", () => {
  it("từ chối kết nối không có cookie phiên", async () => {
    expect(await connectOutcome(connect(nodeA))).toBe(HANDSHAKE_ERROR.unauthenticated);
  });

  it("từ chối token không có trong CSDL", async () => {
    const outcome = await connectOutcome(connect(nodeA, { token: "token-khong-ton-tai" }));
    expect(outcome).toBe(HANDSHAKE_ERROR.unauthenticated);
  });

  it.each([
    ["đã đăng xuất", { revokedAt: new Date() }],
    ["đã hết hạn", { expiresAt: new Date(Date.now() - 1_000) }],
    ["của tài khoản bị khóa", { accountStatus: "SUSPENDED" }],
  ])("từ chối phiên %s", async (_name, overrides) => {
    const { token } = await createSession(overrides);
    const outcome = await connectOutcome(connect(nodeB, { token }));
    expect(outcome).toBe(HANDSHAKE_ERROR.unauthenticated);
  });

  it("trả SERVICE_UNAVAILABLE khi không tra được phiên", async () => {
    const broken = await startNode({
      findSession: () => Promise.reject(new Error("CSDL mất kết nối")),
    });
    try {
      const { token } = await createSession();
      const outcome = await connectOutcome(connect(broken, { token }));
      expect(outcome).toBe(HANDSHAKE_ERROR.unavailable);
    } finally {
      await stopNode(broken);
    }
  });

  it("từ chối bắt tay từ origin lạ dù cookie hợp lệ", async () => {
    const { token } = await createSession();
    const outcome = await connectOutcome(connect(nodeA, { token, origin: "https://evil.example" }));
    expect(outcome).not.toBe("connected");
  });
});

describe("kiểm lại phiên của socket đang mở", () => {
  it("ngắt socket khi phiên bị đăng xuất hoặc tài khoản bị khóa, giữ socket còn hợp lệ", async () => {
    const kept = await createSession();
    const loggedOut = await createSession();
    const locked = await createSession();
    const sockets = [kept, loggedOut, locked].map(({ token }) => connect(nodeA, { token }));
    // Gắn bộ nghe cho cả ba trước khi chờ: socket nối xong trong lúc chờ socket khác thì không lỡ sự kiện.
    const outcomes = await Promise.all(sockets.map(connectOutcome));
    expect(outcomes).toEqual(["connected", "connected", "connected"]);
    const [keptSocket, loggedOutSocket, lockedSocket] = sockets;

    await db.prisma.authSession.update({
      where: { id: loggedOut.sessionId },
      data: { revokedAt: new Date(), revokedReason: "LOGOUT" },
    });
    await db.prisma.user.update({
      where: { id: locked.userId },
      data: { accountStatus: "SUSPENDED" },
    });
    const loggedOutReason = nextEvent<string>(loggedOutSocket!, "disconnect");
    const lockedReason = nextEvent<string>(lockedSocket!, "disconnect");

    // Tiến trình B chỉ kiểm socket của mình, không đụng tới socket nối với A.
    expect(await nodeB.server.recheckSessions()).toBe(0);
    expect(await nodeA.server.recheckSessions()).toBe(2);

    expect(await loggedOutReason).toBe("io server disconnect");
    expect(await lockedReason).toBe("io server disconnect");
    expect(keptSocket!.connected).toBe(true);
  });

  it("bộ hẹn giờ tự kiểm lại và ngắt socket của phiên vừa đăng xuất", async () => {
    const fast = await startNode({ sessionRecheckIntervalMs: 100 });
    try {
      const { sessionId, token } = await createSession();
      const socket = connect(fast, { token });
      expect(await connectOutcome(socket)).toBe("connected");
      const reason = nextEvent<string>(socket, "disconnect");

      await db.prisma.authSession.update({
        where: { id: sessionId },
        data: { revokedAt: new Date(), revokedReason: "LOGOUT" },
      });

      expect(await reason).toBe("io server disconnect");
    } finally {
      await stopNode(fast);
    }
  });
});

describe("health check trên cổng của Realtime (API-130, API-131, T-047)", () => {
  it("live trả 200 và ready trả 200 khi CSDL, Redis thật đều trả lời", async () => {
    const pinger = new Redis(readRedisUrlForTest());
    const node = await startNode({
      readiness: () =>
        checkReadiness({
          db: () => db.prisma.$queryRaw`SELECT 1`,
          redis: () => pinger.ping(),
        }),
    });
    try {
      const live = await fetch(`${node.url}/health/live`);
      const ready = await fetch(`${node.url}/health/ready`);

      expect(live.status).toBe(200);
      expect(ready.status).toBe(200);
      expect(await ready.json()).toEqual({
        status: "ok",
        db: "ok",
        redis: "ok",
        userSuspended: "ok",
      });
    } finally {
      await stopNode(node);
      await pinger.quit();
    }
  });

  it("ready trả 503 SERVICE_NOT_READY khi một phụ thuộc hỏng hoặc đang dừng", async () => {
    let isShuttingDown = false;
    const node = await startNode({
      readiness: () =>
        checkReadiness(
          { db: () => Promise.resolve(), redis: () => Promise.reject(new Error("down")) },
          { isShuttingDown },
        ),
    });
    try {
      const broken = await fetch(`${node.url}/health/ready`);
      expect(broken.status).toBe(503);
      expect(await broken.json()).toMatchObject({ errorCode: "SERVICE_NOT_READY", redis: "fail" });

      isShuttingDown = true;
      const draining = await fetch(`${node.url}/health/ready`);
      expect(await draining.json()).toMatchObject({ shuttingDown: true });
    } finally {
      await stopNode(node);
    }
  });

  it("Redis vẫn tốt nhưng không đăng ký được kênh user:suspended: trả 503, đăng ký lại được thì 200", async () => {
    let isRefused = true;
    const pinger = new Redis(readRedisUrlForTest());
    const node = await startNode({
      readiness: () => checkReadiness({ redis: () => pinger.ping() }),
      onSubClient: (client) => {
        const subscribe = client.subscribe.bind(client);
        client.subscribe = ((...args: Parameters<typeof subscribe>) =>
          isRefused && args.some((arg) => arg === USER_SUSPENDED_CHANNEL)
            ? Promise.reject(new Error("NOPERM"))
            : subscribe(...args)) as typeof client.subscribe;
      },
    });
    try {
      const refused = await fetch(`${node.url}/health/ready`);
      expect(refused.status).toBe(503);
      expect(await refused.json()).toMatchObject({ redis: "ok", userSuspended: "fail" });

      isRefused = false;
      const recovered = await fetch(`${node.url}/health/ready`);
      expect(await recovered.json()).toEqual({ status: "ok", redis: "ok", userSuspended: "ok" });

      // Sẵn sàng trở lại nghĩa là đã thật sự nghe kênh: tin khóa tài khoản ngắt được socket.
      const { userId, token } = await createSession();
      const socket = connect(node, { token });
      expect(await connectOutcome(socket)).toBe("connected");
      const disconnected = nextEvent<string>(socket, "disconnect");
      await pinger.publish(USER_SUSPENDED_CHANNEL, userSuspendedMessage(userId));
      expect(await disconnected).toBe("io server disconnect");
    } finally {
      await stopNode(node);
      await pinger.quit();
    }
  });

  it("đường dẫn lạ trả 404", async () => {
    expect((await fetch(`${nodeA.url}/khong-co`)).status).toBe(404);
  });
});

describe("tra quyền cho sự kiện socket (N14, T-029)", () => {
  async function createOrganizerUnit(contactUserId: string): Promise<string> {
    const university = await db.prisma.university.upsert({
      where: { code: "VKU" },
      update: {},
      create: { code: "VKU", name: "Trường ĐH CNTT&TT Việt - Hàn" },
    });
    const unit = await db.prisma.organizerUnit.create({
      data: {
        universityId: university.id,
        name: `CLB ${contactUserId}`,
        unitType: "CLUB",
        contactUserId,
        contactName: "Liên hệ",
        contactEmail: "lienhe@vku.udn.vn",
      },
    });
    return unit.id;
  }

  it("chỉ tính thành viên BTC chưa thu hồi; Chủ trì được phép, người đã thu hồi nhận 404", async () => {
    const lookup = createPrismaSessionLookup(db.prisma);
    const lead = await createSession();
    const revoked = await createSession();
    const unitId = await createOrganizerUnit(lead.userId);
    await db.prisma.organizerMember.createMany({
      data: [
        { organizerUnitId: unitId, userId: lead.userId, role: "LEAD" },
        { organizerUnitId: unitId, userId: revoked.userId, role: "LEAD", revokedAt: new Date() },
      ],
    });
    const rule: AccessRule = { scope: "organizerUnit", organizerUnitId: unitId, roles: ["LEAD"] };
    const identityOf = (session: { sessionId: string; userId: string }) => ({
      ...session,
      systemRole: "STUDENT",
    });
    const now = new Date();

    await expect(authorizeSocket(identityOf(lead), rule, lookup.findPrincipal, now)).resolves.toBe(
      "ALLOW",
    );
    await expect(
      authorizeSocket(identityOf(revoked), rule, lookup.findPrincipal, now),
    ).resolves.toBe("NOT_FOUND");
  });

  it("tài khoản bị khóa không còn quyền dù socket chưa bị ngắt", async () => {
    const lookup = createPrismaSessionLookup(db.prisma);
    const suspended = await createSession({ accountStatus: "SUSPENDED" });
    await expect(
      lookup.findPrincipal(suspended.sessionId, new Date(), { includeGrants: true }),
    ).resolves.toBeNull();
  });

  it("phiên bị thu hồi sau bắt tay bị từ chối ở sự kiện kế tiếp, không chờ lượt kiểm lại định kỳ", async () => {
    const lookup = createPrismaSessionLookup(db.prisma);
    const { sessionId, token } = await createSession();
    const socket = connect(nodeA, { token });
    expect(await connectOutcome(socket)).toBe("connected");
    const [serverSocket] = (await nodeA.server.io.fetchSockets()).filter(
      (candidate) => candidate.data.sessionId === sessionId,
    );
    const identity = serverSocket!.data;
    const studentsOnly: AccessRule = { scope: "system", systemRoles: ["STUDENT"] };
    await expect(
      authorizeSocket(identity, studentsOnly, lookup.findPrincipal, new Date()),
    ).resolves.toBe("ALLOW");

    await db.prisma.authSession.update({
      where: { id: sessionId },
      data: { revokedAt: new Date(), revokedReason: "LOGOUT" },
    });

    // Tài khoản vẫn ACTIVE, vẫn là STUDENT; socket vẫn mở vì chưa tới lượt kiểm lại phiên.
    expect(socket.connected).toBe(true);
    await expect(
      authorizeSocket(identity, studentsOnly, lookup.findPrincipal, new Date()),
    ).resolves.toBe("UNAUTHENTICATED");
  });

  it("phiên hết hạn bị từ chối dù chưa bị thu hồi", async () => {
    const lookup = createPrismaSessionLookup(db.prisma);
    const { sessionId, userId } = await createSession();
    const identity = { sessionId, userId, systemRole: "STUDENT" };
    const studentsOnly: AccessRule = { scope: "system", systemRoles: ["STUDENT"] };
    const afterExpiry = new Date(Date.now() + 2 * HOUR_MS);

    await expect(
      authorizeSocket(identity, studentsOnly, lookup.findPrincipal, afterExpiry),
    ).resolves.toBe("UNAUTHENTICATED");
  });
});
