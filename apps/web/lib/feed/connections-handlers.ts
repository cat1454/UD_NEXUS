import { createHash } from "node:crypto";

import {
  ApiError,
  FEED_CONNECTION_MAX_OPEN_PER_POST,
  FEED_CONNECTION_REQUESTS_PER_HOUR,
  assertFeedWriter,
  canSendChannelMessage,
  channelWindow,
  checkFeedText,
  connectionPeer,
  connectionRequestExpiresAt,
  effectiveConnectionStatus,
  feedMessagePurgeAfter,
  pageMeta,
  toSkipTake,
  type FeedConnectionBox,
} from "@ud-nexus/core";
import { enqueueEvent, type Prisma, type PrismaClient } from "@ud-nexus/db";

import { apiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";

import * as api from "./connections-endpoints";

type Tx = Prisma.TransactionClient;
type ConnectionRow = Prisma.FeedConnectionGetPayload<object>;

const ACTIVE_STATUSES = ["REQUESTED", "OPEN", "REVEALED"];
const MS_PER_HOUR = 3_600_000;
const FALLBACK_ALIAS = "Ẩn danh";
const EVENT_AGGREGATE = "feed_connection";
// Sự kiện cho Realtime namespace /connections (WS-15, WS-16) và thông báo (WS-17); Web chỉ ghi Outbox.
const STATUS_EVENT = "FEED_CHANNEL_STATUS_CHANGED";
const MESSAGE_EVENT = "FEED_CHANNEL_MESSAGE_CREATED";
const REQUEST_EVENT = "FEED_CONNECTION_REQUESTED";

const iso = (date: Date | null) => (date ? date.toISOString() : null);

async function lockPostRow(tx: Tx, postId: string) {
  await tx.$queryRaw`SELECT id FROM feed_posts WHERE id = ${postId}::uuid FOR UPDATE`;
}
async function lockConnectionRow(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM feed_connections WHERE id = ${id}::uuid FOR UPDATE`;
}

/** Đưa các dòng đã quá hạn của bài về trạng thái hết hạn để predicate chống trùng và đếm kênh đúng. */
async function expireStale(tx: Tx, postId: string, now: Date) {
  await tx.feedConnection.updateMany({
    where: { postId, status: "REQUESTED", requestExpiresAt: { lte: now } },
    data: { status: "REQUEST_EXPIRED" },
  });
  await tx.feedConnection.updateMany({
    where: { postId, status: "OPEN", expiresAt: { lte: now } },
    data: { status: "EXPIRED" },
  });
}

function countOpenChannels(tx: Tx, postId: string, now: Date, excludeId?: string) {
  return tx.feedConnection.count({
    where: {
      postId,
      status: { in: ["OPEN", "REVEALED"] },
      expiresAt: { gt: now },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
  });
}

async function aliasOf(tx: Tx, postId: string, userId: string) {
  const row = await tx.feedAlias.findUnique({ where: { postId_userId: { postId, userId } } });
  return row?.alias ?? FALLBACK_ALIAS;
}

async function toDto(tx: Tx, row: ConnectionRow, userId: string, now: Date) {
  const side = connectionPeer(row, userId);
  const peerId = side === "POSTER" ? row.commenterId : row.posterId;
  return {
    connectionId: row.id,
    postId: row.postId,
    peerAlias: await aliasOf(tx, row.postId, peerId),
    status: effectiveConnectionStatus(row, now),
    requestExpiresAt: row.requestExpiresAt.toISOString(),
    expiresAt: iso(row.expiresAt),
    choiceDeadlineAt: iso(row.revealDeadline),
    myRevealChoice: side === "POSTER" ? row.revealByPoster : row.revealByCommenter,
  };
}

async function findAsParty(tx: Tx, id: string, userId: string) {
  const row = await tx.feedConnection.findFirst({
    where: { id, OR: [{ posterId: userId }, { commenterId: userId }] },
  });
  if (!row) throw new ApiError("NOT_FOUND");
  return row;
}

async function isBlocked(tx: Tx, a: string, b: string) {
  const row = await tx.aliasBlock.findFirst({
    where: {
      OR: [
        { blockerId: a, blockedUserId: b },
        { blockerId: b, blockedUserId: a },
      ],
    },
    select: { id: true },
  });
  return row !== null;
}

function statusEvent(tx: Tx, row: ConnectionRow, status: string, now: Date) {
  return enqueueEvent(tx, {
    aggregateType: EVENT_AGGREGATE,
    aggregateId: row.id,
    eventType: STATUS_EVENT,
    idempotencyKey: `${STATUS_EVENT}:${row.id}:${status}:${now.getTime()}`,
    payload: {
      channelType: "FEED",
      channelId: row.id,
      status,
      expiresAt: iso(row.expiresAt),
      choiceDeadlineAt: iso(row.revealDeadline),
      revealed: status === "REVEALED",
      participantIds: [row.posterId, row.commenterId],
    },
  });
}

function encodeCursor(createdAt: Date, id: string) {
  return Buffer.from(`${createdAt.toISOString()}|${id}`).toString("base64url");
}
function decodeCursor(raw: string) {
  const [time, id] = Buffer.from(raw, "base64url").toString().split("|");
  const createdAt = new Date(time ?? "");
  if (!id || Number.isNaN(createdAt.getTime()) || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw new ApiError("VALIDATION_ERROR", { details: { before: "Con trỏ không hợp lệ." } });
  }
  return { createdAt, id };
}

function boxWhere(
  box: FeedConnectionBox,
  userId: string,
  now: Date,
): Prisma.FeedConnectionWhereInput {
  const waiting = { status: "REQUESTED", requestExpiresAt: { gt: now } };
  switch (box) {
    case "INCOMING":
      return { ...waiting, requesterId: { not: userId } };
    case "OUTGOING":
      return { ...waiting, requesterId: userId };
    case "OPEN":
      return { status: "OPEN", expiresAt: { gt: now } };
    case "EXPIRED":
      return {
        revealDeadline: { gt: now },
        OR: [{ status: "EXPIRED" }, { status: "OPEN", expiresAt: { lte: now } }],
      };
    case "REVEALED":
      return { status: "REVEALED" };
  }
}

export function connectionRoutes(getDb: () => PrismaClient, clock = () => new Date()) {
  async function student(request: Request, write = false) {
    const now = clock();
    const { user } = await requireSession(getDb(), request, now);
    if (user.systemRole !== "STUDENT") throw new ApiError("FORBIDDEN");
    if (write) assertFeedWriter(user, now);
    return { userId: user.id, now };
  }

  const request = apiRoute(api.requestConnection, async ({ request: req, body }) => {
    const { userId, now } = await student(req, true);
    return getDb().$transaction(async (tx) => {
      const comment = await tx.feedComment.findFirst({
        where: { id: body.commentId, status: "VISIBLE", post: { status: "VISIBLE" } },
        include: { post: { select: { id: true, authorId: true } } },
      });
      if (!comment) throw new ApiError("NOT_FOUND");
      const posterId = comment.post.authorId;
      const commenterId = comment.authorId;
      const isParty = userId === posterId || userId === commenterId;
      if (!isParty || posterId === commenterId) throw new ApiError("FORBIDDEN");
      const postId = comment.postId;

      await lockPostRow(tx, postId);
      if (await isBlocked(tx, posterId, commenterId)) throw new ApiError("ALIAS_BLOCKED");

      const since = new Date(now.getTime() - MS_PER_HOUR);
      const recent = await tx.feedConnection.findMany({
        where: { requesterId: userId, createdAt: { gt: since } },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      });
      const oldest = recent[0];
      if (oldest && recent.length >= FEED_CONNECTION_REQUESTS_PER_HOUR) {
        const retryAfterSeconds = Math.ceil(
          (oldest.createdAt.getTime() + MS_PER_HOUR - now.getTime()) / 1000,
        );
        throw new ApiError("RATE_LIMITED", { details: { retryAfterSeconds } });
      }

      await expireStale(tx, postId, now);
      const existing = await tx.feedConnection.findFirst({
        where: { postId, commenterId, status: { in: ACTIVE_STATUSES } },
        select: { id: true },
      });
      if (existing) throw new ApiError("CONNECTION_REQUEST_EXISTS");
      if ((await countOpenChannels(tx, postId, now)) >= FEED_CONNECTION_MAX_OPEN_PER_POST) {
        throw new ApiError("CONNECTION_LIMIT_REACHED");
      }

      let row: ConnectionRow;
      try {
        row = await tx.feedConnection.create({
          data: {
            postId,
            commentId: comment.id,
            posterId,
            commenterId,
            requesterId: userId,
            requestExpiresAt: connectionRequestExpiresAt(now),
            createdAt: now,
          },
        });
      } catch (error) {
        if ((error as { code?: string }).code === "P2002") {
          throw new ApiError("CONNECTION_REQUEST_EXISTS");
        }
        throw error;
      }
      await enqueueEvent(tx, {
        aggregateType: EVENT_AGGREGATE,
        aggregateId: row.id,
        eventType: REQUEST_EVENT,
        idempotencyKey: `${REQUEST_EVENT}:${row.id}`,
        payload: {
          connectionId: row.id,
          recipientId: userId === posterId ? commenterId : posterId,
        },
      });
      return Response.json(await toDto(tx, row, userId, now), { status: 201 });
    });
  });

  const list = apiRoute(api.listConnections, async ({ request: req, query }) => {
    const { userId, now } = await student(req);
    const where: Prisma.FeedConnectionWhereInput = {
      AND: [
        { OR: [{ posterId: userId }, { commenterId: userId }] },
        boxWhere(query.box, userId, now),
      ],
    };
    return getDb().$transaction(
      async (tx) => {
        const rows = await tx.feedConnection.findMany({
          where,
          ...toSkipTake(query),
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
        const data = await Promise.all(rows.map((row) => toDto(tx, row, userId, now)));
        return Response.json({
          data,
          meta: pageMeta(query, await tx.feedConnection.count({ where })),
        });
      },
      { isolationLevel: "RepeatableRead" },
    );
  });

  const accept = apiRoute(api.acceptConnection, async ({ request: req, params }) => {
    const { userId, now } = await student(req, true);
    return getDb().$transaction(async (tx) => {
      const found = await findAsParty(tx, params.connectionId, userId);
      await lockPostRow(tx, found.postId);
      await lockConnectionRow(tx, found.id);
      await expireStale(tx, found.postId, now);
      const row = await tx.feedConnection.findUniqueOrThrow({ where: { id: found.id } });
      if (row.requesterId === userId) throw new ApiError("FORBIDDEN");
      if (row.status === "OPEN" && row.expiresAt && row.expiresAt > now) {
        return Response.json(await toDto(tx, row, userId, now)); // gửi lại: không đổi gì
      }
      if (row.status !== "REQUESTED") throw new ApiError("CONNECTION_NOT_OPEN");
      const post = await tx.feedPost.findFirst({ where: { id: row.postId, status: "VISIBLE" } });
      if (!post) throw new ApiError("CONNECTION_NOT_OPEN");
      if (
        (await countOpenChannels(tx, row.postId, now, row.id)) >= FEED_CONNECTION_MAX_OPEN_PER_POST
      ) {
        throw new ApiError("CONNECTION_LIMIT_REACHED");
      }
      const updated = await tx.feedConnection.update({
        where: { id: row.id },
        data: { status: "OPEN", openedAt: now, ...channelWindow(now) },
      });
      await statusEvent(tx, updated, "OPEN", now);
      return Response.json(await toDto(tx, updated, userId, now));
    });
  });

  const leave = apiRoute(api.leaveConnection, async ({ request: req, params }) => {
    const { userId, now } = await student(req);
    return getDb().$transaction(async (tx) => {
      const found = await findAsParty(tx, params.connectionId, userId);
      await lockConnectionRow(tx, found.id);
      const row = await tx.feedConnection.findUniqueOrThrow({ where: { id: found.id } });
      const status = effectiveConnectionStatus(row, now);
      if (status === "CLOSED") {
        return Response.json({ connectionId: row.id, status: "CLOSED" });
      }
      if (status === "REQUEST_EXPIRED") throw new ApiError("CONNECTION_NOT_OPEN");
      const closed = await tx.feedConnection.update({
        where: { id: row.id },
        data: { status: "CLOSED", closedById: userId },
      });
      await statusEvent(tx, closed, "CLOSED", now);
      return Response.json({ connectionId: row.id, status: "CLOSED" });
    });
  });

  const messages = apiRoute(api.listMessages, async ({ request: req, params, query }) => {
    const { userId, now } = await student(req);
    return getDb().$transaction(async (tx) => {
      const conn = await findAsParty(tx, params.connectionId, userId);
      const status = effectiveConnectionStatus(conn, now);
      if (status === "REQUESTED" || status === "REQUEST_EXPIRED") throw new ApiError("NOT_FOUND");
      const cursor = query.before ? decodeCursor(query.before) : null;
      const rows = await tx.feedConnectionMessage.findMany({
        where: {
          connectionId: conn.id,
          isHidden: false,
          ...(cursor
            ? {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: query.size + 1,
      });
      const page = rows.slice(0, query.size);
      const last = page[page.length - 1];
      const aliases = new Map<string, string>();
      for (const id of [conn.posterId, conn.commenterId]) {
        aliases.set(id, await aliasOf(tx, conn.postId, id));
      }
      return Response.json({
        data: page.reverse().map((m) => ({
          messageId: m.id,
          alias: aliases.get(m.senderId) ?? FALLBACK_ALIAS,
          text: m.body,
          createdAt: m.createdAt.toISOString(),
          isMine: m.senderId === userId,
        })),
        nextCursor: rows.length > query.size && last ? encodeCursor(last.createdAt, last.id) : null,
      });
    });
  });

  const send = apiRoute(api.sendMessage, async ({ request: req, params, body }) => {
    const { userId, now } = await student(req, true);
    return getDb().$transaction(async (tx) => {
      const found = await findAsParty(tx, params.connectionId, userId);
      await lockConnectionRow(tx, found.id);
      const conn = await tx.feedConnection.findUniqueOrThrow({ where: { id: found.id } });
      if (!canSendChannelMessage(conn, now)) throw new ApiError("CONNECTION_NOT_OPEN");
      const alias = await aliasOf(tx, conn.postId, userId);
      const shape = (m: { id: string; body: string; createdAt: Date }) => ({
        messageId: m.id,
        alias,
        text: m.body,
        createdAt: m.createdAt.toISOString(),
        isMine: true,
      });

      // Khóa Outbox giới hạn 100 ký tự: băm bộ ba (kênh, người gửi, clientMsgId).
      const key = body.clientMsgId
        ? "fcm:" +
          createHash("sha256").update(`${conn.id}:${userId}:${body.clientMsgId}`).digest("hex")
        : null;
      if (key) {
        const prior = await tx.outboxEvent.findUnique({ where: { idempotencyKey: key } });
        const priorId = (prior?.payload as { messageId?: string } | null)?.messageId;
        const earlier = priorId
          ? await tx.feedConnectionMessage.findUnique({ where: { id: priorId } })
          : null;
        if (earlier) return Response.json(shape(earlier), { status: 201 });
      }

      checkFeedText(body.text);
      const message = await tx.feedConnectionMessage.create({
        data: {
          connectionId: conn.id,
          senderId: userId,
          body: body.text,
          createdAt: now,
          purgeAfter: feedMessagePurgeAfter(now),
        },
      });
      await enqueueEvent(tx, {
        aggregateType: EVENT_AGGREGATE,
        aggregateId: conn.id,
        eventType: MESSAGE_EVENT,
        idempotencyKey: key ?? `${MESSAGE_EVENT}:${message.id}`,
        payload: {
          channelType: "FEED",
          channelId: conn.id,
          messageId: message.id,
          participantIds: [conn.posterId, conn.commenterId],
        },
      });
      return Response.json(shape(message), { status: 201 });
    });
  });

  return { request, list, accept, leave, messages, send };
}
