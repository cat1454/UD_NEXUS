import {
  ApiError,
  activeChatHistoryConsentFilter,
  buildNotifyEvent,
  FEED_CONNECTION_MAX_OPEN_PER_POST,
  FEED_CONNECTION_REQUESTS_PER_HOUR,
  FEED_CONNECTION_RETRY_HOURS,
  assertFeedWriter,
  feedChannelStatusPayload,
  sendFeedChannelMessage,
  type ConnectionsBridgeMessage,
  type MessageIdempotency,
  channelWindow,
  connectionPeer,
  connectionRequestExpiresAt,
  effectiveConnectionStatus,
  pageMeta,
  toSkipTake,
  type FeedConnectionBox,
} from "@ud-nexus/core";
import {
  enqueueEvent,
  createPrismaFeedChannelStore,
  markChannelRead,
  summarizeChannelUnread,
  type Prisma,
  type PrismaClient,
} from "@ud-nexus/db";

import { apiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { toUnreadDto } from "@/lib/channel-unread/shared";

import * as api from "./connections-endpoints";
import type { FeedHooks } from "./handlers";

type Tx = Prisma.TransactionClient;
type ConnectionRow = Prisma.FeedConnectionGetPayload<object>;

const ACTIVE_STATUSES = ["REQUESTED", "OPEN", "REVEALED"];
const MS_PER_HOUR = 3_600_000;
const FALLBACK_ALIAS = "Ẩn danh";
const iso = (date: Date | null) => (date ? date.toISOString() : null);

async function lockPostRow(tx: Tx, postId: string) {
  await tx.$queryRaw`SELECT id FROM feed_posts WHERE id = ${postId}::uuid FOR UPDATE`;
}
async function lockConnectionRow(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM feed_connections WHERE id = ${id}::uuid FOR UPDATE`;
}

/** Chỉ đóng dòng REQUESTED đã quá hạn của đúng cặp để predicate ux_feed_conn_pair_active không chặn tạo mới. */
async function expireStalePair(tx: Tx, postId: string, commenterId: string, now: Date) {
  await tx.feedConnection.updateMany({
    where: { postId, commenterId, status: "REQUESTED", requestExpiresAt: { lte: now } },
    data: { status: "REQUEST_EXPIRED" },
  });
  await tx.feedConnection.updateMany({
    where: { postId, commenterId, status: "OPEN", expiresAt: { lte: now } },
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

function buildDto(row: ConnectionRow, userId: string, peerAlias: string, now: Date) {
  const side = connectionPeer(row, userId);
  return {
    connectionId: row.id,
    postId: row.postId,
    peerAlias,
    status:
      row.openedAt === null &&
      row.status === "CLOSED" &&
      row.requesterId === userId &&
      row.closedById !== null &&
      row.closedById !== userId &&
      now < row.requestExpiresAt
        ? "REQUESTED"
        : effectiveConnectionStatus(row, now),
    requestExpiresAt: row.requestExpiresAt.toISOString(),
    expiresAt: iso(row.expiresAt),
    choiceDeadlineAt: iso(row.revealDeadline),
    myRevealChoice: side === "POSTER" ? row.revealByPoster : row.revealByCommenter,
  };
}

async function toDto(tx: Tx, row: ConnectionRow, userId: string, now: Date) {
  const side = connectionPeer(row, userId);
  const peerId = side === "POSTER" ? row.commenterId : row.posterId;
  return buildDto(row, userId, await aliasOf(tx, row.postId, peerId), now);
}

async function toDtos(tx: Tx, rows: ConnectionRow[], userId: string, now: Date) {
  if (rows.length === 0) return [];
  const pairs = rows.map((row) => ({
    postId: row.postId,
    userId: connectionPeer(row, userId) === "POSTER" ? row.commenterId : row.posterId,
  }));
  const aliases = await tx.feedAlias.findMany({
    where: { OR: pairs },
    select: { postId: true, userId: true, alias: true },
  });
  const byPair = new Map(aliases.map((a) => [`${a.postId}:${a.userId}`, a.alias]));
  return rows.map((row) => {
    const peerId = connectionPeer(row, userId) === "POSTER" ? row.commenterId : row.posterId;
    return buildDto(row, userId, byPair.get(`${row.postId}:${peerId}`) ?? FALLBACK_ALIAS, now);
  });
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
      // QT6: bên gửi vẫn thấy yêu cầu chờ khi bên nhận từ chối im lặng.
      return {
        requesterId: userId,
        requestExpiresAt: waiting.requestExpiresAt,
        OR: [
          { status: "REQUESTED" },
          { status: "CLOSED", openedAt: null, closedById: { not: userId } },
        ],
      };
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

export interface ConnectionDeps {
  /** Phát sang Realtime qua Redis Pub/Sub; ném lỗi nếu Redis hỏng (nơi gọi ghi log, không làm hỏng yêu cầu). */
  readonly publish: (message: ConnectionsBridgeMessage) => Promise<void>;
  readonly idempotency: () => MessageIdempotency;
  readonly logger: { readonly error: (message: string, error?: unknown) => void };
}

/** API-58: kênh và yêu cầu bị đóng khi xóa bài được phát WS-16 sang Realtime như khi rời kênh. */
export function feedConnectionHooks(deps: ConnectionDeps): FeedHooks {
  return {
    onConnectionsClosed: async (rows, now) => {
      for (const row of rows) {
        await deps.publish({
          type: "channel_status_changed",
          payload: feedChannelStatusPayload(row, now),
        });
      }
    },
    logger: deps.logger,
  };
}

export function connectionRoutes(
  getDb: () => PrismaClient,
  deps: ConnectionDeps,
  clock = () => new Date(),
) {
  /**
   * Phát sau khi giao dịch đã commit. Phát lỗi chỉ ghi log: dữ liệu đã lưu và client lấy lại trạng thái
   * qua API (API-62, API-65) khi kết nối lại.
   */
  async function notifySafely(message: ConnectionsBridgeMessage): Promise<void> {
    try {
      await deps.publish(message);
    } catch {
      deps.logger.error("[web] Không phát được sự kiện kênh trao đổi Bảng tin sang Realtime");
    }
  }
  const statusMessage = (row: ConnectionRow, now: Date): ConnectionsBridgeMessage => ({
    type: "channel_status_changed",
    payload: feedChannelStatusPayload(row, now),
  });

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
      // Bài hoặc bình luận có thể đã bị ẩn trong lúc chờ khóa.
      const visible = await tx.feedComment.findFirst({
        where: { id: comment.id, status: "VISIBLE", post: { status: "VISIBLE" } },
        select: { id: true },
      });
      if (!visible) throw new ApiError("NOT_FOUND");
      if (await isBlocked(tx, posterId, commenterId)) throw new ApiError("ALIAS_BLOCKED");

      // Khóa theo người gửi vì hạn mức dùng chung cho tất cả các bài.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId},61))`;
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

      await expireStalePair(tx, postId, commenterId, now);
      const retryCutoff = new Date(now.getTime() - FEED_CONNECTION_RETRY_HOURS * MS_PER_HOUR);
      const existing = await tx.feedConnection.findFirst({
        where: {
          postId,
          commenterId,
          OR: [
            { status: { in: ACTIVE_STATUSES } },
            { status: "EXPIRED", revealDeadline: { gt: now } },
            { status: "REQUEST_EXPIRED", requestExpiresAt: { gt: retryCutoff } },
            // Từ chối / hủy yêu cầu giữ đúng cửa sổ 72h + 24h như hết hạn im lặng (QT6, chống oracle & spam).
            { status: "CLOSED", openedAt: null, requestExpiresAt: { gt: retryCutoff } },
            // Kênh đã từng mở và bị rời không cho mở lại yêu cầu trên cùng bài.
            { status: "CLOSED", openedAt: { not: null }, closedById: { not: null } },
          ],
        },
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
      // API-75 không có nhóm riêng cho yêu cầu kết nối. ROLE_EVENTS chỉ gửi trong ứng dụng cho sinh viên.
      await enqueueEvent(
        tx,
        buildNotifyEvent({
          aggregateType: "FEED_CONNECTION",
          aggregateId: row.id,
          dedupeKey: "feed-request:" + row.id,
          type: "FEED_CONNECTION_REQUESTED",
          eventGroup: "ROLE_EVENTS",
          recipientIds: [userId === posterId ? commenterId : posterId],
          title: "Bạn có yêu cầu kết nối mới trên Bảng tin",
          body: "Bạn có 72 giờ để chấp nhận yêu cầu.",
        }),
      );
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
        const unread = await summarizeChannelUnread(
          tx,
          "FEED",
          userId,
          rows.map((row) => row.id),
        );
        const dtos = await toDtos(tx, rows, userId, now);
        return Response.json({
          data: dtos.map((dto) => ({ ...dto, ...toUnreadDto(unread.get(dto.connectionId)) })),
          meta: pageMeta(query, await tx.feedConnection.count({ where })),
        });
      },
      { isolationLevel: "RepeatableRead" },
    );
  });

  const accept = apiRoute(api.acceptConnection, async ({ request: req, params }) => {
    const { userId, now } = await student(req, true);
    const result = await getDb().$transaction(async (tx) => {
      const found = await findAsParty(tx, params.connectionId, userId);
      await lockPostRow(tx, found.postId);
      await lockConnectionRow(tx, found.id);
      const row = await tx.feedConnection.findUniqueOrThrow({ where: { id: found.id } });
      if (row.requesterId === userId) throw new ApiError("FORBIDDEN");
      const status = effectiveConnectionStatus(row, now);
      if (status === "OPEN") {
        return { dto: await toDto(tx, row, userId, now), changed: null }; // gửi lại: không đổi gì
      }
      if (status !== "REQUESTED") throw new ApiError("CONNECTION_NOT_OPEN");
      if (await isBlocked(tx, row.posterId, row.commenterId)) throw new ApiError("ALIAS_BLOCKED");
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
      await enqueueEvent(
        tx,
        buildNotifyEvent({
          aggregateType: "FEED_CONNECTION",
          aggregateId: updated.id,
          dedupeKey: "feed-accepted:" + updated.id,
          type: "FEED_CONNECTION_ACCEPTED",
          eventGroup: "ROLE_EVENTS",
          recipientIds: [updated.requesterId],
          title: "Yêu cầu kết nối trên Bảng tin đã được chấp nhận",
          body: "Kênh trao đổi ẩn danh 72 giờ đã mở.",
        }),
      );
      return { dto: await toDto(tx, updated, userId, now), changed: updated };
    });
    if (result.changed) await notifySafely(statusMessage(result.changed, now));
    return Response.json(result.dto);
  });

  const leave = apiRoute(api.leaveConnection, async ({ request: req, params }) => {
    const { userId, now } = await student(req);
    const closed = await getDb().$transaction(async (tx) => {
      const found = await findAsParty(tx, params.connectionId, userId);
      await lockConnectionRow(tx, found.id);
      const row = await tx.feedConnection.findUniqueOrThrow({ where: { id: found.id } });
      const status = effectiveConnectionStatus(row, now);
      if (status === "CLOSED") {
        // Cho phép hủy mục Đã gửi kể cả khi bên nhận đã từ chối trước đó.
        if (row.openedAt === null && row.requesterId === userId && row.closedById !== userId) {
          if (row.requestExpiresAt <= now) throw new ApiError("CONNECTION_NOT_OPEN");
          await tx.feedConnection.update({ where: { id: row.id }, data: { closedById: userId } });
        }
        return { id: row.id, changed: null };
      }
      if (
        status === "REQUEST_EXPIRED" ||
        (status === "REVEALED" && (!row.expiresAt || row.expiresAt <= now)) ||
        (status === "EXPIRED" && (!row.revealDeadline || row.revealDeadline <= now))
      ) {
        throw new ApiError("CONNECTION_NOT_OPEN");
      }
      const updated = await tx.feedConnection.update({
        where: { id: row.id },
        data: { status: "CLOSED", closedById: userId },
      });
      return { id: row.id, changed: row.openedAt === null ? null : updated };
    });
    if (closed.changed) await notifySafely(statusMessage(closed.changed, now));
    return Response.json({ connectionId: closed.id, status: "CLOSED" });
  });

  const messages = apiRoute(api.listMessages, async ({ request: req, params, query }) => {
    const { userId, now } = await student(req);
    return getDb().$transaction(async (tx) => {
      const conn = await findAsParty(tx, params.connectionId, userId);
      const status = effectiveConnectionStatus(conn, now);
      if (conn.openedAt === null || status === "REQUESTED" || status === "REQUEST_EXPIRED")
        throw new ApiError("NOT_FOUND");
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

  const markRead = apiRoute(api.markConnectionRead, async ({ request: req, params, body }) => {
    const { userId } = await student(req);
    const result = await getDb().$transaction(async (tx) => {
      const conn = await findAsParty(tx, params.connectionId, userId);
      if (conn.openedAt === null) throw new ApiError("NOT_FOUND");
      return markChannelRead(tx, "FEED", {
        connectionId: conn.id,
        userId,
        ...(body.messageId ? { messageId: body.messageId } : {}),
      });
    });
    if (result === "MESSAGE_NOT_FOUND") throw new ApiError("NOT_FOUND");
    if (result === "ADVANCED") {
      await notifySafely({
        type: "channel_read",
        payload: { channelType: "FEED", channelId: params.connectionId.toLowerCase(), userId },
      });
    }
    return new Response(null, { status: 204 });
  });

  const send = apiRoute(api.sendMessage, async ({ request: req, params, body }) => {
    const { userId, now } = await student(req);
    // Cùng quy tắc với WS-14 (sendFeedChannelMessage): chặn hạn chế, chặn bí danh, hạn kênh, lọc nội dung.
    const sent = await sendFeedChannelMessage(
      createPrismaFeedChannelStore(getDb(), activeChatHistoryConsentFilter()),
      deps.idempotency(),
      {
        channelId: params.connectionId,
        userId,
        clientMsgId: body.clientMsgId,
        text: body.text,
        now,
      },
    );
    if (!sent.isReplay) {
      const conn = await getDb().feedConnection.findUniqueOrThrow({
        where: { id: params.connectionId },
        select: { posterId: true, commenterId: true },
      });
      await notifySafely({
        type: "channel_message_created",
        recipientIds: [conn.posterId, conn.commenterId].filter((id) => id !== userId),
        payload: {
          channelType: "FEED",
          channelId: params.connectionId.toLowerCase(),
          messageId: sent.messageId,
          alias: sent.alias,
          text: sent.text,
          createdAt: sent.createdAt.toISOString(),
        },
      });
    }
    return Response.json(
      {
        messageId: sent.messageId,
        alias: sent.alias,
        text: sent.text,
        createdAt: sent.createdAt.toISOString(),
        isMine: true,
      },
      { status: 201 },
    );
  });

  const privateHeaders = { headers: { "Cache-Control": "private, no-store" } };
  const fields = {
    id: true,
    fullName: true,
    email: true,
    schoolEmail: true,
    university: { select: { name: true } },
  } as const;
  function identity(user: Prisma.UserGetPayload<{ select: typeof fields }>) {
    return {
      userId: user.id,
      displayName: user.fullName,
      contactEmail: user.schoolEmail ?? user.email,
      university: user.university?.name ?? null,
    };
  }
  async function visiblePeer(tx: Tx, row: ConnectionRow, userId: string) {
    if (
      row.status !== "REVEALED" ||
      !row.revealedAt ||
      !row.revealByPoster ||
      !row.revealByCommenter
    )
      return {};
    if (await isBlocked(tx, row.posterId, row.commenterId)) throw new ApiError("NOT_FOUND");
    const id = userId === row.posterId ? row.commenterId : row.posterId;
    return {
      peerIdentity: identity(await tx.user.findUniqueOrThrow({ where: { id }, select: fields })),
    };
  }
  const detail = apiRoute(api.connectionDetail, async ({ request, params }) => {
    const { userId, now } = await student(request);
    return getDb().$transaction(async (tx) => {
      const row = await findAsParty(tx, params.connectionId, userId);
      if (await isBlocked(tx, row.posterId, row.commenterId)) throw new ApiError("NOT_FOUND");
      return Response.json(
        {
          ...(await toDto(tx, row, userId, now)),
          revealed: row.status === "REVEALED",
          serverTime: now.toISOString(),
          ...(await visiblePeer(tx, row, userId)),
        },
        privateHeaders,
      );
    });
  });
  const reveal = apiRoute(api.revealChoice, async ({ request, params, body }) => {
    const { userId } = await student(request, true);
    const result = await getDb().$transaction(async (tx) => {
      const found = await findAsParty(tx, params.connectionId, userId);
      await lockPostRow(tx, found.postId);
      await lockConnectionRow(tx, found.id);
      const row = await findAsParty(tx, found.id, userId);
      const now = clock();
      if (await isBlocked(tx, row.posterId, row.commenterId)) throw new ApiError("ALIAS_BLOCKED");
      if (row.status === "REVEALED" && body.reveal)
        return {
          changed: null,
          dto: { myRevealChoice: true, revealed: true, ...(await visiblePeer(tx, row, userId)) },
        };
      if (
        !["OPEN", "EXPIRED"].includes(row.status) ||
        !row.revealDeadline ||
        row.revealDeadline <= now
      )
        throw new ApiError("CHOICE_WINDOW_CLOSED");
      const poster = row.posterId === userId;
      const revealed = body.reveal && (poster ? row.revealByCommenter : row.revealByPoster);
      const updated = await tx.feedConnection.update({
        where: { id: row.id },
        data: {
          ...(poster ? { revealByPoster: body.reveal } : { revealByCommenter: body.reveal }),
          ...(revealed ? { status: "REVEALED", revealedAt: now } : {}),
        },
      });
      return {
        changed: revealed ? statusMessage(updated, now) : null,
        dto: { myRevealChoice: body.reveal, revealed, ...(await visiblePeer(tx, updated, userId)) },
      };
    });
    if (result.changed) await notifySafely(result.changed);
    return Response.json(result.dto, privateHeaders);
  });
  const contacts = apiRoute(api.listContacts, async ({ request, query }) => {
    const { userId } = await student(request);
    const db = getDb();
    const items = new Map<
      string,
      { source: "DROP" | "FEED"; connectedAt: string; userId: string }
    >();
    function add(id: string, source: "FEED" | "DROP", at: Date | null) {
      if (!at || id === userId) return;
      const key = id + source,
        connectedAt = at.toISOString();
      if ((items.get(key)?.connectedAt ?? "") < connectedAt)
        items.set(key, { source, connectedAt, userId: id });
    }
    if (query.source !== "DROP") {
      const rows = await db.feedConnection.findMany({
        where: {
          revealedAt: { not: null },
          revealByPoster: true,
          revealByCommenter: true,
          OR: [{ posterId: userId }, { commenterId: userId }],
        },
        select: { posterId: true, commenterId: true, revealedAt: true },
      });
      for (const row of rows)
        add(row.posterId === userId ? row.commenterId : row.posterId, "FEED", row.revealedAt);
    }
    if (query.source !== "FEED") {
      const rooms = await db.dropRoom.findMany({
        where: {
          outcome: { in: ["TEAM_FORMED", "CANDIDATE_JOINED"] },
          participants: { some: { userId } },
        },
        select: {
          outcome: true,
          teamId: true,
          createdTeamId: true,
          closedAt: true,
        },
      });
      const teamClosedAt = new Map<string, Date | null>();
      for (const room of rooms) {
        const resultTeamId = room.outcome === "TEAM_FORMED" ? room.createdTeamId : room.teamId;
        if (!resultTeamId) continue;
        const previous = teamClosedAt.get(resultTeamId);
        if (previous === undefined || (room.closedAt && (!previous || room.closedAt > previous))) {
          teamClosedAt.set(resultTeamId, room.closedAt);
        }
      }
      if (teamClosedAt.size > 0) {
        const activeMembers = await db.teamMember.findMany({
          where: { teamId: { in: [...teamClosedAt.keys()] }, leftAt: null },
          select: { teamId: true, userId: true },
        });
        const byTeam = new Map<string, string[]>();
        for (const member of activeMembers) {
          const list = byTeam.get(member.teamId) ?? [];
          list.push(member.userId);
          byTeam.set(member.teamId, list);
        }
        // Chỉ trả liên hệ DROP khi chính người xem và đồng đội vẫn đang ở trong đội kết quả (leftAt IS NULL).
        for (const [teamId, members] of byTeam.entries()) {
          if (!members.includes(userId)) continue;
          const connectedAt = teamClosedAt.get(teamId) ?? null;
          for (const peerId of members) {
            if (peerId !== userId) add(peerId, "DROP", connectedAt);
          }
        }
      }
    }
    const blocks = await db.aliasBlock.findMany({
      where: { OR: [{ blockerId: userId }, { blockedUserId: userId }] },
      select: { blockerId: true, blockedUserId: true },
    });
    const excluded = new Set(blocks.flatMap((b) => [b.blockerId, b.blockedUserId]));
    const anonymous = await db.user.findMany({
      where: { id: { in: [...items.values()].map((c) => c.userId) }, anonymizedAt: { not: null } },
      select: { id: true },
    });
    for (const user of anonymous) excluded.add(user.id);
    const sorted = [...items.values()]
      .filter((c) => !excluded.has(c.userId))
      .sort(
        (a, b) => b.connectedAt.localeCompare(a.connectedAt) || a.userId.localeCompare(b.userId),
      );
    const { skip, take } = toSkipTake(query);
    const page = sorted.slice(skip, skip + take);
    const users = await db.user.findMany({
      where: { id: { in: page.map((c) => c.userId) }, anonymizedAt: null },
      select: fields,
    });
    const data = page.flatMap((c) => {
      const u = users.find((u) => u.id === c.userId);
      return u ? [{ ...c, ...identity(u) }] : [];
    });
    return Response.json({ data, meta: pageMeta(query, sorted.length) }, privateHeaders);
  });
  return { request, list, accept, leave, messages, send, markRead, detail, reveal, contacts };
}
