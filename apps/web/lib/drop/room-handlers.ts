// Bộ xử lý API-50 (T-070). Cùng truy vấn (@ud-nexus/db) và cùng hàm dựng dữ liệu (@ud-nexus/core) với
// Realtime, nên tải lại trang nhận đúng những gì ack của join_room và message_created đã gửi.
import { ApiError, buildDropRoomDetail } from "@ud-nexus/core";
import { findDropRoomSnapshot, listDropRoomMessages, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";

import type { getDropRoomEndpoint } from "./room-endpoints";

export interface DropRoomDeps {
  readonly prisma: () => PrismaClient;
  /** participant id đang nối tới Realtime. */
  readonly onlineParticipants: (participantIds: readonly string[]) => Promise<ReadonlySet<string>>;
  readonly now: () => Date;
}

export function createGetDropRoomHandler(
  deps: DropRoomDeps,
): ApiHandler<typeof getDropRoomEndpoint> {
  return async ({ request, params }) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now());
    const found = await findDropRoomSnapshot(prisma, params.roomId, session.user.id);
    if (found === null) throw new ApiError("NOT_FOUND");

    const [messages, onlineIds] = await Promise.all([
      listDropRoomMessages(prisma, params.roomId),
      deps.onlineParticipants(found.snapshot.members.map((member) => member.id)),
    ]);
    const body = buildDropRoomDetail({ ...found, onlineIds, now: deps.now() }, messages);
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  };
}
