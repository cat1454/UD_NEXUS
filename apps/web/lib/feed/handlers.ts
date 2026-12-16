import { randomBytes } from "node:crypto";
import {
  ApiError,
  FEED_POSTS_PER_DAY,
  FEED_COMMENTS_PER_HOUR,
  FEED_REACTION_TYPES,
  assertFeedWriter,
  checkFeedText,
  excerpt,
  feedDay,
  pageMeta,
  toSkipTake,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient, FeedConnectionModel, FeedPostModel } from "@ud-nexus/db";
import { apiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { readCookie } from "@/lib/auth/cookies";
import { SESSION_COOKIE } from "@/lib/auth/session";
import * as api from "./endpoints";
type Tx = Prisma.TransactionClient;
const COMMENT_WINDOW_MS = 60 * 60 * 1000;
const empty = () => new Response(null, { status: 204 });
async function aliasFor(tx: Tx, postId: string, userId: string) {
  const row = await tx.feedAlias.upsert({
    where: { postId_userId: { postId, userId } },
    create: { postId, userId, alias: "Bạn " + randomBytes(10).toString("hex") },
    update: { userId },
  });
  return row.alias;
}
async function visible(tx: Tx, id: string) {
  const post = await tx.feedPost.findFirst({ where: { id, status: "VISIBLE" } });
  if (!post) throw new ApiError("NOT_FOUND");
  return post;
}
async function lockPost(tx: Tx, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id.toLowerCase()},103))`;
}
async function allowed(tx: Tx, postId: string, userId: string) {
  await lockPost(tx, postId);
  const { authorId } = await visible(tx, postId);
  if (
    await tx.aliasBlock.findFirst({
      where: {
        OR: [
          { blockerId: userId, blockedUserId: authorId },
          { blockerId: authorId, blockedUserId: userId },
        ],
      },
    })
  )
    throw new ApiError("ALIAS_BLOCKED");
  return authorId;
}
async function present(tx: Tx, posts: FeedPostModel[], guest: boolean) {
  const ids = posts.map((p) => p.id);
  const aliases = await tx.feedAlias.findMany({
    where: { postId: { in: ids }, userId: { in: posts.map((p) => p.authorId) } },
  });
  const counts = await tx.feedComment.groupBy({
    by: ["postId"],
    where: { postId: { in: ids }, status: "VISIBLE" },
    _count: true,
  });
  return posts.map((p) => ({
    postId: p.id,
    alias: aliases.find((a) => a.postId === p.id && a.userId === p.authorId)?.alias ?? "Ẩn danh",
    competitionId: p.competitionId,
    createdAt: p.createdAt,
    content: guest ? excerpt(p.body) : p.body,
    commentCount: counts.find((c) => c.postId === p.id)?._count ?? 0,
  }));
}
const ACTIVE_CONNECTION_STATUSES = ["REQUESTED", "OPEN", "REVEALED"];

export interface FeedHooks {
  /**
   * Nhận các kênh và yêu cầu vừa đóng vì xóa bài (status = CLOSED), gọi sau khi commit để phát WS-16 sang
   * Realtime. Lỗi chỉ ghi log: dữ liệu đã lưu, client lấy lại trạng thái qua API-62 khi kết nối lại.
   */
  readonly onConnectionsClosed?: (rows: FeedConnectionModel[], now: Date) => Promise<void>;
  readonly logger?: { readonly error: (message: string, error?: unknown) => void };
}

export function feedRoutes(
  getDb: () => PrismaClient,
  clock = () => new Date(),
  hooks: FeedHooks = {},
) {
  async function student(request: Request, write = false) {
    const now = clock();
    const { user } = await requireSession(getDb(), request, now);
    if (user.systemRole !== "STUDENT") throw new ApiError("FORBIDDEN");
    if (write) assertFeedWriter(user, now);
    return user.id;
  }
  const list = apiRoute(api.list, async ({ request, query }) => {
    const guest = !readCookie(request, SESSION_COOKIE);
    if (!guest) await student(request);
    const { competitionId, keyword, sort } = query;
    return getDb().$transaction(
      async (tx) => {
        const where: Prisma.FeedPostWhereInput = {
          status: "VISIBLE",
          ...(competitionId ? { competitionId } : {}),
          ...(keyword
            ? { body: { contains: keyword.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" } }
            : {}),
        };
        const posts = await tx.feedPost.findMany({
          where,
          ...toSkipTake(query),
          orderBy: [
            { createdAt: sort === "createdAt,asc" ? "asc" : "desc" },
            { id: sort === "createdAt,asc" ? "asc" : "desc" },
          ],
        });
        return Response.json({
          data: await present(tx, posts, guest),
          meta: pageMeta(query, await tx.feedPost.count({ where })),
        });
      },
      { isolationLevel: "RepeatableRead" },
    );
  });
  const create = apiRoute(api.create, async ({ request, body: { content, competitionId } }) => {
    const authorId = await student(request, true);
    checkFeedText(content);
    return getDb().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${authorId},56))`;
      const now = clock(),
        { start, end } = feedDay(now);
      if (
        (await tx.feedPost.count({ where: { authorId, createdAt: { gte: start, lt: end } } })) >=
        FEED_POSTS_PER_DAY
      )
        throw new ApiError("RATE_LIMITED", {
          details: { retryAfterSeconds: Math.ceil((end.getTime() - now.getTime()) / 1000) },
        });
      if (
        competitionId &&
        !(await tx.competition.findFirst({ where: { id: competitionId, status: "PUBLISHED" } }))
      )
        throw new ApiError("NOT_FOUND");
      const { id: postId } = await tx.feedPost.create({
        data: { authorId, body: content, competitionId: competitionId ?? null, createdAt: now },
      });
      return Response.json(
        { postId, alias: await aliasFor(tx, postId, authorId) },
        { status: 201 },
      );
    });
  });
  const detail = apiRoute(api.detail, async ({ request, params: { postId } }) => {
    const userId = await student(request);
    return getDb().$transaction(async (tx) => {
      const [post] = await present(tx, [await visible(tx, postId)], false);
      const mine = await tx.feedAlias.findUnique({ where: { postId_userId: { postId, userId } } });
      const groups = await tx.feedReaction.groupBy({
        by: ["kind"],
        where: { postId },
        _count: true,
      });
      const myRows = await tx.feedReaction.findMany({ where: { postId, userId } });
      return Response.json({
        ...post,
        myAlias: mine?.alias ?? null,
        reactions: FEED_REACTION_TYPES.map((type) => ({
          type,
          count: groups.find((g) => g.kind === type)?._count ?? 0,
        })),
        myReactions: FEED_REACTION_TYPES.filter((type) => myRows.some((r) => r.kind === type)),
      });
    });
  });
  const remove = apiRoute(api.remove, async ({ request, params: { postId } }) => {
    const authorId = await student(request);
    const now = clock();
    const closed = await getDb().$transaction(async (tx) => {
      await lockPost(tx, postId);
      const { count } = await tx.feedPost.updateMany({
        where: { id: postId, authorId, status: { not: "REMOVED" } },
        data: { status: "REMOVED" },
      });
      if (!count) throw new ApiError("NOT_FOUND");
      const where = { postId, status: { in: ACTIVE_CONNECTION_STATUSES } };
      const rows = await tx.feedConnection.findMany({ where, orderBy: { createdAt: "asc" } });
      await tx.feedConnection.updateMany({
        where,
        data: { status: "CLOSED", closedById: authorId },
      });
      return rows.map((row) => ({ ...row, status: "CLOSED", closedById: authorId }));
    });
    if (closed.length > 0 && hooks.onConnectionsClosed) {
      try {
        await hooks.onConnectionsClosed(closed, now);
      } catch (error) {
        (hooks.logger ?? console).error("[web] Không phát được WS-16 khi xóa bài Bảng tin", error);
      }
    }
    return empty();
  });
  const comments = apiRoute(api.comments, async ({ request, params: { postId }, query }) => {
    await student(request);
    return getDb().$transaction(async (tx) => {
      await visible(tx, postId);
      const where = { postId, status: "VISIBLE" };
      const rows = await tx.feedComment.findMany({
        where,
        ...toSkipTake(query),
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      const aliases = await tx.feedAlias.findMany({
        where: { postId, userId: { in: rows.map((r) => r.authorId) } },
      });
      return Response.json({
        data: rows.map((r) => ({
          commentId: r.id,
          content: r.body,
          tag: r.directionTag,
          createdAt: r.createdAt,
          alias: aliases.find((a) => a.userId === r.authorId)?.alias ?? "Ẩn danh",
        })),
        meta: pageMeta(query, await tx.feedComment.count({ where })),
      });
    });
  });
  const reply = apiRoute(
    api.reply,
    async ({ request, params: { postId }, body: { tag, content } }) => {
      const authorId = await student(request, true);
      if (!tag) throw new ApiError("COMMENT_TAG_REQUIRED");
      checkFeedText(content);
      return getDb().$transaction(async (tx) => {
        await allowed(tx, postId, authorId);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${authorId}, 59))`;
        const now = clock();
        const limit = await tx.feedComment.findFirst({
          where: { authorId, createdAt: { gt: new Date(now.getTime() - COMMENT_WINDOW_MS) } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: FEED_COMMENTS_PER_HOUR - 1,
          select: { createdAt: true },
        });
        if (limit) {
          throw new ApiError("RATE_LIMITED", {
            details: {
              retryAfterSeconds: Math.ceil(
                (limit.createdAt.getTime() + COMMENT_WINDOW_MS - now.getTime()) / 1000,
              ),
            },
          });
        }
        const alias = await aliasFor(tx, postId, authorId);
        const { id: commentId, createdAt } = await tx.feedComment.create({
          data: { postId, authorId, directionTag: tag, body: content, createdAt: now },
        });
        return Response.json({ commentId, createdAt, tag, content, alias }, { status: 201 });
      });
    },
  );
  function reaction(add: boolean) {
    return apiRoute(
      add ? api.rate : api.unrate,
      async ({ request, params: { postId, type: kind } }) => {
        const userId = await student(request, add);
        return getDb().$transaction(async (tx) => {
          const data = { postId, userId, kind };
          if (add) {
            const authorId = await allowed(tx, postId, userId);
            if (authorId === userId) throw new ApiError("FORBIDDEN");
            await aliasFor(tx, postId, userId);
            await tx.feedReaction.createMany({ data, skipDuplicates: true });
          } else {
            await lockPost(tx, postId);
            await visible(tx, postId);
            await tx.feedReaction.deleteMany({ where: data });
          }
          return empty();
        });
      },
    );
  }
  return {
    list,
    create,
    detail,
    remove,
    comments,
    reply,
    rate: reaction(true),
    unrate: reaction(false),
  };
}
