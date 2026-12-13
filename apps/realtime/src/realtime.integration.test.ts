// Hai tiến trình Realtime chung một Redis và một CSDL (T-030): phòng được chia sẻ qua Redis adapter,
// kết nối không có phiên hợp lệ bị từ chối khi bắt tay.
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";

import { checkReadiness, type AccessRule, type ReadinessReport } from "@ud-nexus/core";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { Redis } from "ioredis";
import { io as connectClient, type Socket as ClientSocket } from "socket.io-client";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { authorizeSocket } from "./access";
import { createRealtimeServer, userRoom, type RealtimeServer } from "./server";
import { HANDSHAKE_ERROR, SESSION_COOKIE, hashSessionToken } from "./session-auth";
import { createPrismaSessionLookup, type SessionLookup } from "./session-lookup";

const WEB_ORIGIN = "http://localhost:3000";
const HOUR_MS = 3_600_000;
const EVENT_TIMEOUT_MS = 5_000;
const POLL_INTERVAL_MS = 50;
/** Kênh yêu cầu của Redis adapter cho namespace "/" (mỗi tiến trình subscribe một lần). */
const ADAPTER_REQUEST_CHANNEL = "socket.io-request#/#";

interface RunningNode {
  readonly server: RealtimeServer;
  readonly url: string;
  readonly redis: readonly Redis[];
}

let db: TestDatabase;
let nodeA: RunningNode;
let nodeB: RunningNode;
const clients: ClientSocket[] = [];
let userCounter = 0;

function readRedisUrlForTest(): string {
  const url = process.env.REDIS_URL;
  if (url === undefined || url === "") {
    throw new Error("Thiếu REDIS_URL cho test tích hợp. Chạy `docker compose up -d redis`.");
  }
  return url;
}

interface NodeOverrides extends Partial<SessionLookup> {
  readonly sessionRecheckIntervalMs?: number;
  readonly readiness?: () => Promise<ReadinessReport>;
}

async function startNode(overrides: NodeOverrides = {}): Promise<RunningNode> {
  const pubClient = new Redis(readRedisUrlForTest());
  const subClient = pubClient.duplicate();
  const server = createRealtimeServer({
    webOrigin: WEB_ORIGIN,
    ...createPrismaSessionLookup(db.prisma),
    ...overrides,
    pubClient,
    subClient,
    logger: { error: () => undefined },
  });
  await new Promise<void>((resolve) => server.httpServer.listen(0, "127.0.0.1", resolve));
  const { port } = server.httpServer.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}`, redis: [pubClient, subClient] };
}

/**
 * Chờ tới khi đủ `count` tiến trình đã subscribe kênh của adapter. Subscribe chạy bất đồng bộ trên kết
 * nối Redis riêng, nên gửi ngay sau khi dựng máy chủ có thể đến trước khi tiến trình kia kịp nghe.
 */
async function waitForAdapterSubscribers(redis: Redis, count: number): Promise<void> {
  const deadline = Date.now() + EVENT_TIMEOUT_MS;
  for (;;) {
    const reply = (await redis.pubsub("NUMSUB", ADAPTER_REQUEST_CHANNEL)) as [string, number];
    if (Number(reply[1]) >= count) return;
    if (Date.now() > deadline) throw new Error("Redis adapter chưa subscribe kịp");
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

async function stopNode(node: RunningNode | undefined): Promise<void> {
  if (node === undefined) return;
  await node.server.io.close();
  await Promise.all(node.redis.map((client) => client.quit()));
}

interface SessionOverrides {
  readonly revokedAt?: Date;
  readonly expiresAt?: Date;
  readonly accountStatus?: string;
}

/** Tạo người dùng và phiên ghi theo đúng định dạng của Web (token_hash = SHA-256 hex). */
async function createSession(overrides: SessionOverrides = {}) {
  userCounter += 1;
  const now = new Date();
  const user = await db.prisma.user.create({
    data: {
      email: `rt${userCounter}@vku.udn.vn`,
      fullName: `Người dùng ${userCounter}`,
      authProvider: "GOOGLE",
      providerSubject: `rt-sub-${userCounter}`,
      verificationStatus: "DOMAIN_VERIFIED",
      accountStatus: overrides.accountStatus ?? "ACTIVE",
    },
  });
  const token = randomBytes(32).toString("base64url");
  const session = await db.prisma.authSession.create({
    data: {
      userId: user.id,
      tokenHash: hashSessionToken(token),
      csrfSecretHash: hashSessionToken(`csrf-${token}`),
      lastSeenAt: now,
      expiresAt: overrides.expiresAt ?? new Date(now.getTime() + HOUR_MS),
      absoluteExpiresAt: new Date(now.getTime() + 24 * HOUR_MS),
      revokedAt: overrides.revokedAt ?? null,
      revokedReason: overrides.revokedAt === undefined ? null : "LOGOUT",
    },
  });
  return { userId: user.id, sessionId: session.id, token };
}

interface ConnectOptions {
  readonly token?: string;
  readonly origin?: string;
}

function connect(node: RunningNode, options: ConnectOptions = {}): ClientSocket {
  const headers: Record<string, string> = { origin: options.origin ?? WEB_ORIGIN };
  if (options.token !== undefined) headers.cookie = `${SESSION_COOKIE}=${options.token}`;
  const socket = connectClient(node.url, {
    transports: ["websocket"],
    extraHeaders: headers,
    reconnection: false,
    forceNew: true,
  });
  clients.push(socket);
  return socket;
}

/**
 * Trả "connected" khi bắt tay thành công, hoặc `err.message` của `connect_error`. Gọi ngay sau `connect()`
 * (cùng một lượt chạy), vì sự kiện đã phát trước khi gắn bộ nghe sẽ bị lỡ.
 */
function connectOutcome(socket: ClientSocket): Promise<string> {
  if (socket.connected) return Promise.resolve("connected");
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Quá thời gian chờ bắt tay")),
      EVENT_TIMEOUT_MS,
    );
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve("connected");
    });
    socket.once("connect_error", (error) => {
      clearTimeout(timer);
      resolve(error.message);
    });
  });
}

function nextEvent<T>(socket: ClientSocket, event: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Không nhận được ${event}`)), EVENT_TIMEOUT_MS);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

beforeAll(async () => {
  db = await createTestDatabase("realtime");
  nodeA = await startNode();
  nodeB = await startNode();
  await waitForAdapterSubscribers(nodeA.redis[0]!, 2);
});

afterEach(() => {
  for (const socket of clients.splice(0)) socket.disconnect();
});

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
      expect(await ready.json()).toEqual({ status: "ok", db: "ok", redis: "ok" });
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
        name: `CLB ${userCounter}`,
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
    await expect(lookup.findPrincipal(suspended.sessionId, new Date())).resolves.toBeNull();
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
