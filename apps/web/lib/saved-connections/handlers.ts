// Bộ xử lý API-11 và API-53 → API-55 (N04, QT1, QT5, QT11, QT12, T-100). Cùng truy vấn (@ud-nexus/db) và
// cùng dịch vụ gửi tin (@ud-nexus/core) với adapter SAVED của Realtime.
import {
  ApiError,
  STUDENT_SYSTEM_ROLE,
  activeChatHistoryConsentFilter,
  createSavedClaimPorts,
  effectiveSavedStatus,
  pageMeta,
  savedStatusPayload,
  sendSavedConnectionMessage,
  toSkipTake,
  type MessageClaimRedis,
  type SavedMessagePorts,
} from "@ud-nexus/core";
import {
  closeSavedConnection,
  createSavedMessage,
  findSavedConnectionAccess,
  hasSavedMessage,
  listSavedConnections,
  listSavedMessages,
  listTakeawayCards,
  markChannelRead,
  summarizeChannelUnread,
  type PrismaClient,
} from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { toUnreadDto } from "@/lib/channel-unread/shared";

import type {
  closeSavedConnectionEndpoint,
  listSavedConnectionsEndpoint,
  listSavedMessagesEndpoint,
  listTakeawayCardsEndpoint,
  markSavedConnectionReadEndpoint,
  sendSavedMessageEndpoint,
} from "./endpoints";

export interface SavedConnectionDeps {
  readonly prisma: () => PrismaClient;
  readonly redis: () => MessageClaimRedis;
  readonly now: () => Date;
  /** Phát tới Realtime qua Redis Pub/Sub sau khi đã commit (CONNECTIONS_BRIDGE_CHANNEL). */
  readonly publish: (message: string) => Promise<void>;
}

const NO_STORE = { "cache-control": "no-store" } as const;

async function requireStudent(deps: SavedConnectionDeps, request: Request) {
  const session = await requireSession(deps.prisma(), request, deps.now());
  if (session.user.systemRole !== STUDENT_SYSTEM_ROLE) throw new ApiError("FORBIDDEN");
  return session.user.id;
}

/** Phát sự kiện lỗi không làm hỏng yêu cầu đã commit. */
async function publishSafely(deps: SavedConnectionDeps, message: string): Promise<void> {
  try {
    await deps.publish(message);
  } catch {
    console.error(
      JSON.stringify({ level: "error", msg: "Không phát được sự kiện kênh kết nối cho Realtime" }),
    );
  }
}

export function createListTakeawayCardsHandler(
  deps: SavedConnectionDeps,
): ApiHandler<typeof listTakeawayCardsEndpoint> {
  return async ({ request, query }) => {
    const userId = await requireStudent(deps, request);
    const { total, rows } = await listTakeawayCards(deps.prisma(), userId, toSkipTake(query));
    const data = rows.map((card) => ({
      takeawayCardId: card.id,
      roomId: card.roomId,
      prompt: card.prompt,
      ownStatement: card.ownStatement,
      pinnedPoints: toPinnedPoints(card.pinnedPoints),
      isPublic: card.isPublic,
      createdAt: card.createdAt.toISOString(),
    }));
    return Response.json({ data, meta: pageMeta(query, total) }, { headers: NO_STORE });
  };
}

/** Cột JSONB tự do: chỉ giữ phần tử đúng dạng {alias, body}. */
function toPinnedPoints(value: unknown): { alias: string | null; body: string }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null) return [];
    const { alias, body } = item as { alias?: unknown; body?: unknown };
    if (typeof body !== "string") return [];
    return [{ alias: typeof alias === "string" ? alias : null, body }];
  });
}

export function createListSavedConnectionsHandler(
  deps: SavedConnectionDeps,
): ApiHandler<typeof listSavedConnectionsEndpoint> {
  return async ({ request, query }) => {
    const userId = await requireStudent(deps, request);
    const now = deps.now();
    if (query.savedConnectionId) {
      const row = await findSavedConnectionAccess(deps.prisma(), query.savedConnectionId, userId);
      if (!row) return Response.json([], { headers: NO_STORE });
      const status = effectiveSavedStatus(row, now);
      const unread = await summarizeChannelUnread(deps.prisma(), "SAVED", userId, [
        row.connectionId,
      ]);
      const channel = {
        savedConnectionId: row.connectionId,
        peerAlias: row.peerAlias,
        status,
        expiresAt: row.expiresAt.toISOString(),
        ...toUnreadDto(unread.get(row.connectionId)),
      };
      return Response.json(query.status && status !== query.status ? [] : [channel], {
        headers: NO_STORE,
      });
    }
    const rows = await listSavedConnections(deps.prisma(), userId, {
      ...(query.status === undefined ? {} : { status: query.status }),
      now,
    });
    const unread = await summarizeChannelUnread(
      deps.prisma(),
      "SAVED",
      userId,
      rows.map((row) => row.savedConnectionId),
    );
    const body = rows.map((row) => ({
      savedConnectionId: row.savedConnectionId,
      peerAlias: row.peerAlias,
      status: effectiveSavedStatus(row, now),
      expiresAt: row.expiresAt.toISOString(),
      ...toUnreadDto(unread.get(row.savedConnectionId)),
    }));
    return Response.json(body, { headers: NO_STORE });
  };
}

export function createListSavedMessagesHandler(
  deps: SavedConnectionDeps,
): ApiHandler<typeof listSavedMessagesEndpoint> {
  return async ({ request, params, query }) => {
    const userId = await requireStudent(deps, request);
    const prisma = deps.prisma();
    const access = await findSavedConnectionAccess(prisma, params.savedConnectionId, userId);
    if (access === null) throw new ApiError("NOT_FOUND");
    const before = query.before;
    const page = await listSavedMessages(prisma, access.connectionId, {
      ...(before === undefined ? {} : { before: before.toLowerCase() }),
      size: query.size,
    });
    const data = page.items.map((item) => ({
      messageId: item.id,
      alias: item.alias,
      text: item.body,
      createdAt: item.createdAt.toISOString(),
      isMine: item.participantId === access.participantId,
    }));
    return Response.json({ data, nextCursor: page.nextCursor }, { headers: NO_STORE });
  };
}

function buildPorts(deps: SavedConnectionDeps): SavedMessagePorts {
  const prisma = deps.prisma();
  return {
    ...createSavedClaimPorts(deps.redis()),
    findAccess: (connectionId, userId) => findSavedConnectionAccess(prisma, connectionId, userId),
    findSender: async (userId) => {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          accountStatus: true,
          anonRestrictedUntil: true,
          consentRecords: {
            where: activeChatHistoryConsentFilter(),
            select: { id: true },
            take: 1,
          },
        },
      });
      if (user === null) return null;
      const { consentRecords, ...account } = user;
      return { ...account, hasChatConsent: consentRecords.length > 0 };
    },
    hasMessage: (messageId) => hasSavedMessage(prisma, messageId),
    createMessage: (message) => createSavedMessage(prisma, message),
  };
}

export function createSendSavedMessageHandler(
  deps: SavedConnectionDeps,
): ApiHandler<typeof sendSavedMessageEndpoint> {
  return async ({ request, params, body }) => {
    const userId = await requireStudent(deps, request);
    const result = await sendSavedConnectionMessage(buildPorts(deps), {
      channelId: params.savedConnectionId,
      userId,
      clientMsgId: body.clientMsgId,
      text: body.text,
      now: deps.now(),
    });
    if (result.payload === null) {
      return Response.json({ messageId: result.messageId }, { status: 200, headers: NO_STORE });
    }
    const access = await findSavedConnectionAccess(deps.prisma(), params.savedConnectionId, userId);
    await publishSafely(
      deps,
      JSON.stringify({
        type: "channel_message_created",
        payload: result.payload,
        ...(access ? { recipientIds: [access.peerUserId] } : {}),
      }),
    );
    return Response.json({ messageId: result.messageId }, { status: 201, headers: NO_STORE });
  };
}

export function createCloseSavedConnectionHandler(
  deps: SavedConnectionDeps,
): ApiHandler<typeof closeSavedConnectionEndpoint> {
  return async ({ request, params }) => {
    const userId = await requireStudent(deps, request);
    const now = deps.now();
    const result = await closeSavedConnection(deps.prisma(), params.savedConnectionId, userId, now);
    if (result === null) throw new ApiError("NOT_FOUND");
    if (result.isChanged) {
      const payload = savedStatusPayload(
        params.savedConnectionId,
        { status: "CLOSED", expiresAt: result.expiresAt },
        now,
      );
      await publishSafely(deps, JSON.stringify({ type: "channel_status_changed", payload }));
    }
    return Response.json({ status: "CLOSED" }, { headers: NO_STORE });
  };
}

export function createMarkSavedConnectionReadHandler(
  deps: SavedConnectionDeps,
): ApiHandler<typeof markSavedConnectionReadEndpoint> {
  return async ({ request, params, body }) => {
    const userId = await requireStudent(deps, request);
    const prisma = deps.prisma();
    const access = await findSavedConnectionAccess(prisma, params.savedConnectionId, userId);
    if (access === null) throw new ApiError("NOT_FOUND");
    const result = await markChannelRead(prisma, "SAVED", {
      connectionId: access.connectionId,
      userId,
      ...(body.messageId ? { messageId: body.messageId } : {}),
    });
    if (result === "MESSAGE_NOT_FOUND") throw new ApiError("NOT_FOUND");
    if (result === "ADVANCED") {
      const payload = {
        channelType: "SAVED",
        channelId: access.connectionId.toLowerCase(),
        userId,
      };
      await publishSafely(deps, JSON.stringify({ type: "channel_read", payload }));
    }
    return new Response(null, { status: 204, headers: NO_STORE });
  };
}
