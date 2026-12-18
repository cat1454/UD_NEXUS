// Dựng tiến trình Realtime, phiên đăng nhập và client Socket.IO cho test tích hợp. Chỉ import từ test.
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";

import type { ReadinessReport, RenewableFieldLockStore } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { Redis } from "ioredis";
import { io as connectClient, type Socket as ClientSocket } from "socket.io-client";

import type { ConnectionChannelAdapters } from "../connections/adapter";
import { createPrismaDropStore } from "../drop/store";
import { createPrismaEditorStore, type EditorStore } from "../editor/store";
import { createRealtimeServer, type RealtimeServer } from "../server";
import { SESSION_COOKIE, hashSessionToken } from "../session-auth";
import { createPrismaSessionLookup, type SessionLookup } from "../session-lookup";

export const WEB_ORIGIN = "http://localhost:3000";
export const HOUR_MS = 3_600_000;
export const EVENT_TIMEOUT_MS = 5_000;
const POLL_INTERVAL_MS = 50;
/** Kênh yêu cầu của Redis adapter cho namespace "/" (mỗi tiến trình subscribe một lần). */
const ADAPTER_REQUEST_CHANNEL = "socket.io-request#/#";

export interface RunningNode {
  readonly server: RealtimeServer;
  readonly url: string;
  readonly redis: readonly Redis[];
}

export function readRedisUrlForTest(): string {
  const url = process.env.REDIS_URL;
  if (url === undefined || url === "") {
    throw new Error("Thiếu REDIS_URL cho test tích hợp. Chạy `docker compose up -d redis`.");
  }
  return url;
}

export interface NodeOverrides extends Partial<SessionLookup> {
  readonly sessionRecheckIntervalMs?: number;
  readonly timeSyncIntervalMs?: number;
  readonly dropSweepIntervalMs?: number;
  readonly editorReconcileIntervalMs?: number;
  readonly editorStore?: EditorStore;
  readonly lockStore?: RenewableFieldLockStore;
  readonly logHmacKey?: string;
  readonly writeLog?: (level: "info" | "warn" | "error", line: string) => void;
  readonly now?: () => Date;
  readonly connectionAdapters?: ConnectionChannelAdapters;
  readonly readiness?: () => Promise<ReadinessReport>;
  /** Chỉnh kết nối subscribe trước khi máy chủ dùng, để chèn lỗi đăng ký kênh. */
  readonly onSubClient?: (client: Redis) => void;
}

export async function startNode(
  prisma: PrismaClient,
  overrides: NodeOverrides = {},
): Promise<RunningNode> {
  const pubClient = new Redis(readRedisUrlForTest());
  const subClient = pubClient.duplicate();
  const { onSubClient, ...options } = overrides;
  onSubClient?.(subClient);
  const server = createRealtimeServer({
    webOrigin: WEB_ORIGIN,
    ...createPrismaSessionLookup(prisma),
    dropStore: createPrismaDropStore(prisma),
    editorStore: createPrismaEditorStore(prisma),
    ...options,
    pubClient,
    subClient,
    logger: { error: () => undefined },
  });
  await new Promise<void>((resolve) => server.httpServer.listen(0, "127.0.0.1", resolve));
  await server.ready;
  const { port } = server.httpServer.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}`, redis: [pubClient, subClient] };
}

/**
 * Chờ tới khi đủ `count` tiến trình đã subscribe kênh của adapter. Subscribe chạy bất đồng bộ trên kết
 * nối Redis riêng, nên gửi ngay sau khi dựng máy chủ có thể đến trước khi tiến trình kia kịp nghe.
 */
export async function waitForAdapterSubscribers(
  redis: Redis,
  count: number,
  channel: string = ADAPTER_REQUEST_CHANNEL,
): Promise<void> {
  const deadline = Date.now() + EVENT_TIMEOUT_MS;
  for (;;) {
    const reply = (await redis.pubsub("NUMSUB", channel)) as [string, number];
    if (Number(reply[1]) >= count) return;
    if (Date.now() > deadline) throw new Error("Redis adapter chưa subscribe kịp");
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

export async function stopNode(node: RunningNode | undefined): Promise<void> {
  if (node === undefined) return;
  await node.server.close();
  await Promise.all(node.redis.map((client) => client.quit()));
}

export interface SessionOverrides {
  readonly revokedAt?: Date;
  readonly expiresAt?: Date;
  readonly accountStatus?: string;
}

let userCounter = 0;

/** Tạo người dùng và phiên ghi theo đúng định dạng của Web (token_hash = SHA-256 hex). */
export async function createSession(prisma: PrismaClient, overrides: SessionOverrides = {}) {
  userCounter += 1;
  const now = new Date();
  const user = await prisma.user.create({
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
  const session = await prisma.authSession.create({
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

export interface ConnectOptions {
  readonly token?: string;
  readonly origin?: string;
  /** Mã tương quan gửi trong `auth` của bắt tay (T-082). */
  readonly correlationId?: string;
  /** Namespace, ví dụ "/drop"; mặc định "/". */
  readonly namespace?: string;
}

const clients: ClientSocket[] = [];

export function connect(node: RunningNode, options: ConnectOptions = {}): ClientSocket {
  const headers: Record<string, string> = { origin: options.origin ?? WEB_ORIGIN };
  if (options.token !== undefined) headers.cookie = `${SESSION_COOKIE}=${options.token}`;
  const socket = connectClient(`${node.url}${options.namespace ?? ""}`, {
    transports: ["websocket"],
    extraHeaders: headers,
    ...(options.correlationId === undefined
      ? {}
      : { auth: { correlationId: options.correlationId } }),
    reconnection: false,
    forceNew: true,
  });
  clients.push(socket);
  return socket;
}

export function disconnectAll(): void {
  for (const socket of clients.splice(0)) socket.disconnect();
}

/**
 * Trả "connected" khi bắt tay thành công, hoặc `err.message` của `connect_error`. Gọi ngay sau `connect()`
 * (cùng một lượt chạy), vì sự kiện đã phát trước khi gắn bộ nghe sẽ bị lỡ.
 */
export function connectOutcome(socket: ClientSocket): Promise<string> {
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

export function nextEvent<T>(
  socket: ClientSocket,
  event: string,
  matches: (payload: T) => boolean = () => true,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const listener = (payload: T) => {
      if (!matches(payload)) return;
      clearTimeout(timer);
      socket.off(event, listener);
      resolve(payload);
    };
    const timer = setTimeout(() => {
      socket.off(event, listener);
      reject(new Error(`Không nhận được ${event}`));
    }, EVENT_TIMEOUT_MS);
    socket.on(event, listener);
  });
}
