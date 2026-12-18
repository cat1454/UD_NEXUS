import {
  ApiError,
  type ChannelStatusChangedPayload,
  feedChannelStatusPayload,
  pageMeta,
  savedStatusPayload,
  toSkipTake,
} from "@ud-nexus/core";
import {
  closeFeedConnectionsForBlock,
  closeSavedConnectionsBetween,
  type Prisma,
  type PrismaClient,
} from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";

import type {
  createAliasBlockEndpoint,
  deleteAliasBlockEndpoint,
  listAliasBlocksEndpoint,
} from "./endpoints";

type Tx = Prisma.TransactionClient;
export interface AliasBlockDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly publish: (message: string) => Promise<void>;
  readonly logger?: { readonly error: (message: string, error?: unknown) => void };
}

async function requireStudent(db: PrismaClient, request: Request, now: Date) {
  const { user } = await requireSession(db, request, now);
  if (user.systemRole !== "STUDENT") throw new ApiError("FORBIDDEN");
  return user.id;
}

async function resolveTarget(
  tx: Tx,
  userId: string,
  contextType: "FEED_POST" | "DROP_ROOM" | "FEED_CONNECTION" | "SAVED_CONNECTION",
  contextId: string,
  alias: string,
): Promise<{ blockedUserId: string; alias: string } | null> {
  if (contextType === "FEED_POST") {
    const knownAlias = await tx.feedAlias.findFirst({
      where: { postId: contextId, alias, userId: { not: userId }, post: { status: "VISIBLE" } },
      select: { userId: true, alias: true },
    });
    return knownAlias ? { blockedUserId: knownAlias.userId, alias: knownAlias.alias } : null;
  }

  if (contextType === "DROP_ROOM") {
    const participants = await tx.dropParticipant.findMany({
      where: { roomId: contextId, userId },
      select: { userId: true },
    });
    if (participants.length === 0) return null;
    const peer = await tx.dropParticipant.findFirst({
      where: { roomId: contextId, userId: { not: userId }, alias },
      select: { userId: true, alias: true },
    });
    return peer ? { blockedUserId: peer.userId, alias: peer.alias } : null;
  }

  if (contextType === "FEED_CONNECTION") {
    const connection = await tx.feedConnection.findUnique({
      where: { id: contextId },
      select: { postId: true, posterId: true, commenterId: true },
    });
    if (!connection || ![connection.posterId, connection.commenterId].includes(userId)) return null;
    const peerId = connection.posterId === userId ? connection.commenterId : connection.posterId;
    const knownAlias = await tx.feedAlias.findUnique({
      where: { postId_userId: { postId: connection.postId, userId: peerId } },
      select: { alias: true },
    });
    return knownAlias?.alias === alias ? { blockedUserId: peerId, alias: knownAlias.alias } : null;
  }

  const connection = await tx.savedConnection.findFirst({
    where: {
      id: contextId,
      room: { participants: { some: { userId, isDecider: true } } },
    },
    select: {
      room: {
        select: {
          participants: { where: { isDecider: true }, select: { userId: true, alias: true } },
        },
      },
    },
  });
  if (!connection) return null;
  const peer = connection.room.participants.find((participant) => participant.userId !== userId);
  return peer?.alias === alias ? { blockedUserId: peer.userId, alias: peer.alias } : null;
}

function isUniqueConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

async function publishClosedChannels(
  deps: AliasBlockDeps,
  payloads: ChannelStatusChangedPayload[],
) {
  for (const payload of payloads) {
    const message = JSON.stringify({
      type: "channel_status_changed",
      payload,
    });
    try {
      await deps.publish(message);
    } catch (error) {
      (deps.logger ?? console).error("[web] Không phát được WS-16 sau khi chặn bí danh", error);
    }
  }
}

export function createAliasBlockHandler(
  deps: AliasBlockDeps,
): ApiHandler<typeof createAliasBlockEndpoint> {
  return async ({ request, body }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const userId = await requireStudent(prisma, request, now);
    let result;
    try {
      result = await prisma.$transaction(async (tx) => {
        const target = await resolveTarget(
          tx,
          userId,
          body.contextType,
          body.contextId,
          body.alias,
        );
        if (!target || target.blockedUserId === userId) throw new ApiError("NOT_FOUND");
        const block = await tx.aliasBlock.create({
          data: {
            blockerId: userId,
            blockedUserId: target.blockedUserId,
            contextType: body.contextType,
            contextId: body.contextId,
            alias: target.alias,
            createdAt: now,
          },
          select: { id: true },
        });
        const feed = await closeFeedConnectionsForBlock(tx, userId, target.blockedUserId);
        const saved = await closeSavedConnectionsBetween(tx, userId, target.blockedUserId, now);
        return { blockId: block.id, feed, saved };
      });
    } catch (error) {
      if (isUniqueConflict(error)) throw new ApiError("CONFLICT");
      throw error;
    }
    const { blockId, feed, saved } = result;
    await publishClosedChannels(deps, [
      ...saved.map((row) =>
        savedStatusPayload(row.id, { status: "CLOSED", expiresAt: row.expiresAt }, now),
      ),
      ...feed.map((row) => feedChannelStatusPayload(row, now)),
    ]);
    return Response.json({ blockId }, { status: 201 });
  };
}

export function createDeleteAliasBlockHandler(
  deps: AliasBlockDeps,
): ApiHandler<typeof deleteAliasBlockEndpoint> {
  return async ({ request, params }) => {
    const prisma = deps.prisma();
    const userId = await requireStudent(prisma, request, deps.now());
    // Owner predicate prevents deleting another user's block. Missing, foreign, and repeated IDs all
    // have the same empty 204 response, so the route does not confirm whether a foreign block exists.
    await prisma.aliasBlock.deleteMany({ where: { id: params.blockId, blockerId: userId } });
    return new Response(null, { status: 204 });
  };
}

export function createListAliasBlocksHandler(
  deps: AliasBlockDeps,
): ApiHandler<typeof listAliasBlocksEndpoint> {
  return async ({ request, query }) => {
    const prisma = deps.prisma();
    const userId = await requireStudent(prisma, request, deps.now());
    const [total, rows] = await Promise.all([
      prisma.aliasBlock.count({ where: { blockerId: userId } }),
      prisma.aliasBlock.findMany({
        where: { blockerId: userId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...toSkipTake(query),
        select: { id: true, contextType: true, contextId: true, alias: true, createdAt: true },
      }),
    ]);
    return Response.json({
      data: rows.map((row) => ({
        blockId: row.id,
        contextType: row.contextType,
        contextId: row.contextId,
        alias: row.alias,
        createdAt: row.createdAt.toISOString(),
      })),
      meta: pageMeta(query, total),
    });
  };
}
