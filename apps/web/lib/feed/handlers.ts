import { randomInt } from "node:crypto";
import {
  ApiError,
  FEED_POSTS_PER_DAY,
  FEED_EXCERPT_MAX_LENGTH,
  FEED_COMMENTS_PER_HOUR,
  FEED_REACTION_TYPES,
  assertFeedWriter,
  checkFeedText,
  excerpt,
  feedDay,
  pageMeta,
  pickFeedAlias,
  toSkipTake,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient, FeedConnectionModel, FeedPostModel } from "@ud-nexus/db";
import { apiRoute } from "@/lib/api/route";
import { optionalSession, requireSession } from "@/lib/auth/guard";
import * as api from "./endpoints";
type Tx = Prisma.TransactionClient;
const COMMENT_WINDOW_MS = 60 * 60 * 1000;
const empty = () => new Response(null, { status: 204 });
/** Số lần thử lại khi bí danh vừa chọn bị người khác giành trước trong cùng bài (UNIQUE post_id, alias). */
const ALIAS_ATTEMPTS = 5;
const randomAliasIndex = (size: number) => randomInt(size);
/** Bí danh cố định theo cặp (bài, người dùng), dễ đọc và không trùng trong bài (#370). */
export async function aliasFor(tx: Tx, postId: string, userId: string): Promise<string> {
  const where = { postId_userId: { postId, userId } };
  for (let attempt = 0; attempt < ALIAS_ATTEMPTS; attempt += 1) {
    const existing = await tx.feedAlias.findUnique({ where, select: { alias: true } });
    if (existing) return existing.alias;
    const used = await tx.feedAlias.findMany({ where: { postId }, select: { alias: true } });
    const alias = pickFeedAlias(new Set(used.map((row) => row.alias)), randomAliasIndex);
    // Trùng khóa (bài, người) hoặc (bài, bí danh) đều bị bỏ qua; vòng sau đọc lại để phân biệt.
    await tx.feedAlias.createMany({ data: { postId, userId, alias }, skipDuplicates: true });
  }
  const row = await tx.feedAlias.findUnique({ where, select: { alias: true } });
  if (row) return row.alias;
  throw new ApiError("CONFLICT");
}
async function visible(tx: Tx, id: string) {
  const post = await tx.feedPost.findFirst({ where: { id, status: "VISIBLE" } });
  if (!post) throw new ApiError("NOT_FOUND");
  return post;
}
async function lockPost(tx: Tx, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id.toLowerCase()},103))`;
}
async function isAliasBlocked(tx: Tx, firstUserId: string, secondUserId: string) {
  if (firstUserId === secondUserId) return false;
  const block = await tx.aliasBlock.findFirst({
    where: {
      OR: [
        { blockerId: firstUserId, blockedUserId: secondUserId },
        { blockerId: secondUserId, blockedUserId: firstUserId },
      ],
    },
    select: { id: true },
  });
  return block !== null;
}
async function findBlockedUserIds(tx: Tx, userId: string): Promise<string[]> {
  const rows = await tx.aliasBlock.findMany({
    where: { OR: [{ blockerId: userId }, { blockedUserId: userId }] },
    select: { blockerId: true, blockedUserId: true },
  });
  const blocked = new Set<string>();
  for (const row of rows) {
    blocked.add(row.blockerId === userId ? row.blockedUserId : row.blockerId);
  }
  return [...blocked];
}
async function allowed(
  tx: Tx,
  postId: string,
  userId: string,
  blockedError: "ALIAS_BLOCKED" | "NOT_FOUND" = "ALIAS_BLOCKED",
) {
  await lockPost(tx, postId);
  const { authorId } = await visible(tx, postId);
  if (await isAliasBlocked(tx, userId, authorId)) throw new ApiError(blockedError);
  return authorId;
}
async function present(
  tx: Tx,
  posts: FeedPostModel[],
  guest: boolean,
  blockedIds: readonly string[] = [],
) {
  if (posts.length === 0) return [];
  const ids = posts.map((p) => p.id);
  const aliases = await tx.feedAlias.findMany({
    where: { OR: posts.map((p) => ({ postId: p.id, userId: p.authorId })) },
    select: { postId: true, alias: true },
  });
  const aliasByPost = new Map(aliases.map((a) => [a.postId, a.alias]));
  const counts = await tx.feedComment.groupBy({
    by: ["postId"],
    where: {
      postId: { in: ids },
      status: "VISIBLE",
      ...(blockedIds.length > 0 ? { authorId: { notIn: [...blockedIds] } } : {}),
    },
    _count: true,
  });
  const countByPost = new Map(counts.map((c) => [c.postId, c._count]));
  // Một truy vấn gộp cho cả trang (#369); khách không xem được đánh giá nên không đếm.
  const reactionRows = guest
    ? []
    : await tx.feedReaction.groupBy({
        by: ["postId", "kind"],
        where: { postId: { in: ids } },
        _count: true,
      });
  const reactionCount = new Map(reactionRows.map((r) => [`${r.postId}:${r.kind}`, r._count]));
  return posts.map((p) => ({
    postId: p.id,
    alias: aliasByPost.get(p.id) ?? "Ẩn danh",
    competitionId: p.competitionId,
    createdAt: p.createdAt,
    content: guest ? excerpt(p.body) : p.body,
    commentCount: countByPost.get(p.id) ?? 0,
    reactions: guest
      ? null
      : FEED_REACTION_TYPES.map((type) => ({
          type,
          count: reactionCount.get(`${p.id}:${type}`) ?? 0,
        })),
  }));
}
const ACTIVE_CONNECTION_STATUSES = ["REQUESTED", "OPEN", "EXPIRED"];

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
    const session = await optionalSession(getDb(), request, clock());
    const guest = session === null;
    const viewerId = session?.user.id ?? null;
    const { competitionId, keyword, sort } = query;
    return getDb().$transaction(
      async (tx) => {
        const blockedIds = viewerId ? await findBlockedUserIds(tx, viewerId) : [];
        if (guest && keyword) {
          // PostgreSQL char_length counts code points like Array.from in excerpt().
          const { skip, take } = toSkipTake(query);
          const asc = sort === "createdAt,asc";
          const matches = await tx.$queryRaw<{ id: string | null; total: number }[]>`
            WITH visible AS (
              SELECT id,created_at FROM feed_posts
              WHERE status='VISIBLE' AND (${competitionId ?? null}::uuid IS NULL OR competition_id=${competitionId ?? null}::uuid)
              AND strpos(lower(left(body,least(${FEED_EXCERPT_MAX_LENGTH}::int,char_length(body)/2))),lower(${keyword}))>0
            ), page AS (
              SELECT id FROM visible ORDER BY
              CASE WHEN ${asc} THEN created_at END ASC, CASE WHEN ${asc} THEN id END ASC,
              created_at DESC,id DESC LIMIT ${take} OFFSET ${skip}
            )
            SELECT page.id, totals.total FROM (SELECT count(*)::int AS total FROM visible) totals LEFT JOIN page ON true`;
          const posts = await tx.feedPost.findMany({
            where: { id: { in: matches.flatMap((row) => (row.id ? [row.id] : [])) } },
            orderBy: [{ createdAt: asc ? "asc" : "desc" }, { id: asc ? "asc" : "desc" }],
          });
          return Response.json({
            data: await present(tx, posts, true, []),
            meta: pageMeta(query, matches[0]?.total ?? 0),
          });
        }
        const where: Prisma.FeedPostWhereInput = {
          status: "VISIBLE",
          ...(blockedIds.length > 0 ? { authorId: { notIn: blockedIds } } : {}),
          // Bài người xem đã ẩn (API-173, #366) chỉ biến mất khỏi Bảng tin của chính họ.
          ...(viewerId ? { feedPostHidePostRows: { none: { userId: viewerId } } } : {}),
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
          data: await present(tx, posts, guest, blockedIds),
          meta: pageMeta(query, await tx.feedPost.count({ where })),
        });
      },
      { isolationLevel: "RepeatableRead" },
    );
  });
  const create = apiRoute(api.create, async ({ request, body: { content, competitionId } }) => {
    const authorId = await student(request, true);
    const post = await getDb().$transaction((tx) =>
      publishIdea(tx, { authorId, content, competitionId, source: "DIRECT" }, clock),
    );
    return Response.json(post, { status: 201 });
  });
  const detail = apiRoute(api.detail, async ({ request, params: { postId } }) => {
    const userId = await student(request);
    return getDb().$transaction(async (tx) => {
      const found = await visible(tx, postId);
      const blockedIds = await findBlockedUserIds(tx, userId);
      if (blockedIds.includes(found.authorId)) throw new ApiError("NOT_FOUND");
      const [post] = await present(tx, [found], false, blockedIds);
      const mine = await tx.feedAlias.findUnique({ where: { postId_userId: { postId, userId } } });
      const myRows = await tx.feedReaction.findMany({ where: { postId, userId } });
      return Response.json({
        ...post,
        myAlias: mine?.alias ?? null,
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
        where: { id: postId, authorId, status: "VISIBLE" },
        data: { status: "REMOVED" },
      });
      if (!count) throw new ApiError("NOT_FOUND");
      // API-58: đóng cả kênh đã lộ diện còn hạn. Giữ revealedAt và hai lựa chọn
      // để phân biệt liên hệ đã định danh với kênh ẩn danh sau khi đóng.
      const where = {
        postId,
        OR: [
          { status: { in: ACTIVE_CONNECTION_STATUSES } },
          { status: "REVEALED", expiresAt: { gt: now } },
        ],
      };
      return tx.feedConnection.updateManyAndReturn({
        where,
        data: { status: "CLOSED", closedById: authorId },
      });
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
    const userId = await student(request);
    return getDb().$transaction(
      async (tx) => {
        const post = await visible(tx, postId);
        const blockedIds = await findBlockedUserIds(tx, userId);
        if (blockedIds.includes(post.authorId)) throw new ApiError("NOT_FOUND");
        const where: Prisma.FeedCommentWhereInput = {
          postId,
          status: "VISIBLE",
          ...(blockedIds.length > 0 ? { authorId: { notIn: blockedIds } } : {}),
        };
        const rows = await tx.feedComment.findMany({
          where,
          ...toSkipTake(query),
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });
        const authorIds = [...new Set(rows.map((r) => r.authorId))];
        const aliases =
          authorIds.length > 0
            ? await tx.feedAlias.findMany({
                where: { postId, userId: { in: authorIds } },
                select: { userId: true, alias: true },
              })
            : [];
        const aliasByUser = new Map(aliases.map((a) => [a.userId, a.alias]));
        return Response.json({
          data: rows.map((r) => ({
            commentId: r.id,
            content: r.body,
            tag: r.directionTag,
            createdAt: r.createdAt,
            alias: aliasByUser.get(r.authorId) ?? "Ẩn danh",
          })),
          meta: pageMeta(query, await tx.feedComment.count({ where })),
        });
      },
      { isolationLevel: "RepeatableRead" },
    );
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
  function hiding(hide: boolean) {
    return apiRoute(hide ? api.hide : api.unhide, async ({ request, params: { postId } }) => {
      const userId = await student(request);
      await getDb().$transaction(async (tx) => {
        await visible(tx, postId);
        const data = { userId, postId };
        if (hide) await tx.feedPostHide.createMany({ data, skipDuplicates: true });
        else await tx.feedPostHide.deleteMany({ where: data });
      });
      return empty();
    });
  }
  function reaction(add: boolean) {
    return apiRoute(
      add ? api.rate : api.unrate,
      async ({ request, params: { postId, type: kind } }) => {
        const userId = await student(request, add);
        return getDb().$transaction(async (tx) => {
          const data = { postId, userId, kind };
          if (add) {
            const authorId = await allowed(tx, postId, userId, "NOT_FOUND");
            if (authorId === userId) throw new ApiError("FORBIDDEN");
            await aliasFor(tx, postId, userId);
            await tx.feedReaction.createMany({ data, skipDuplicates: true });
          } else {
            await allowed(tx, postId, userId, "NOT_FOUND");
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
    hide: hiding(true),
    unhide: hiding(false),
  };
}

export async function publishIdea(
  tx: Tx,
  {
    authorId,
    content,
    competitionId,
    source,
  }: {
    authorId: string;
    content: string;
    competitionId?: string;
    source: "DIRECT" | "ELIMINATED_TEAM";
  },
  clock: () => Date,
) {
  checkFeedText(content);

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
    source === "DIRECT" &&
    competitionId &&
    !(await tx.competition.findFirst({ where: { id: competitionId, status: "PUBLISHED" } }))
  )
    throw new ApiError("NOT_FOUND");
  const { id: postId } = await tx.feedPost.create({
    data: { source, authorId, body: content, competitionId: competitionId ?? null, createdAt: now },
  });
  return { postId, alias: await aliasFor(tx, postId, authorId) };
}
