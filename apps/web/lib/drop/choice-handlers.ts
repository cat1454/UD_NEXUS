// Bộ xử lý API-51 và API-52 (N04, QT3, QT5, T-098). Cùng dịch vụ (@ud-nexus/db) và cùng quy tắc
// (@ud-nexus/core) với Socket.IO (WS-10, WS-11) và Worker, nên mọi đường chốt cho cùng kết quả.
import {
  ApiError,
  buildDropRoomOutcome,
  decideDropOutcome,
  isDropChoiceWindowOpen,
  isDropRoomDue,
  savedConnectionExpiresAt,
} from "@ud-nexus/core";
import {
  findDropRoomOutcome,
  resolveDropRoom,
  submitDropChoice,
  type PrismaClient,
} from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";

import type { getDropRoomOutcomeEndpoint, submitDropChoiceEndpoint } from "./choice-endpoints";

export interface DropChoiceDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  /** Báo Realtime (Redis Pub/Sub) phòng vừa có kết quả; lỗi chỉ ghi log. */
  readonly publishOutcome: (roomId: string) => Promise<void>;
}

const CHOICE_RULES = { isChoiceWindowOpen: isDropChoiceWindowOpen };
const RESOLVE_RULES = {
  isDue: isDropRoomDue,
  decide: decideDropOutcome,
  savedConnectionExpiresAt,
};

export function createSubmitDropChoiceHandler(
  deps: DropChoiceDeps,
): ApiHandler<typeof submitDropChoiceEndpoint> {
  return async ({ request, params, body }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);
    const result = await submitDropChoice(
      prisma,
      { roomId: params.roomId, userId: session.user.id, choice: body.choice, now },
      CHOICE_RULES,
    );
    if (result.status === "NOT_FOUND") throw new ApiError("NOT_FOUND");
    if (result.status === "FORBIDDEN") {
      throw new ApiError("FORBIDDEN", {
        message: "Chỉ người có quyền quyết định của phòng được gửi lựa chọn.",
        hint: "Trưởng nhóm và ứng viên chọn thay cho cả hai bên.",
      });
    }
    if (result.status !== "ACCEPTED") throw new ApiError("CHOICE_WINDOW_CLOSED");
    return Response.json(
      { accepted: true, choice: result.choice },
      { headers: { "cache-control": "no-store" } },
    );
  };
}

function logFallbackAnomaly(roomId: string, outcome: string, reasons: readonly string[]): void {
  console.error(
    JSON.stringify({
      level: "error",
      msg: "Bất thường khi chốt phòng ở API-52: hạ kết quả an toàn",
      roomId,
      outcome,
      reasons,
    }),
  );
}

function logPublishFailure(roomId: string, error: unknown): void {
  console.error(
    JSON.stringify({
      level: "error",
      msg: "Không báo được kết quả phòng cho Realtime",
      roomId,
      error: error instanceof Error ? { name: error.name, message: error.message } : String(error),
    }),
  );
}

export function createGetDropRoomOutcomeHandler(
  deps: DropChoiceDeps,
): ApiHandler<typeof getDropRoomOutcomeEndpoint> {
  return async ({ request, params }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);
    const userId = session.user.id;
    let found = await findDropRoomOutcome(prisma, params.roomId, userId);
    if (found === null) throw new ApiError("NOT_FOUND");

    if (found.result === null) {
      if (!isDropRoomDue(found.room, now)) {
        throw new ApiError("CONFLICT", {
          message: "Phòng chưa kết thúc.",
          hint: "Kết quả có sau khi hết thời gian lựa chọn.",
        });
      }
      // Worker chưa kịp chốt: chốt thay. Cùng khóa dòng phòng nên không tạo hai kết quả.
      const resolved = await resolveDropRoom(prisma, { roomId: params.roomId, now }, RESOLVE_RULES);
      if (resolved.status === "RESOLVED") {
        if (resolved.fallbackReasons.length > 0) {
          logFallbackAnomaly(params.roomId, resolved.outcome, resolved.fallbackReasons);
        }
        await deps.publishOutcome(params.roomId).catch((error: unknown) => {
          logPublishFailure(params.roomId, error);
        });
      }
      found = await findDropRoomOutcome(prisma, params.roomId, userId);
    }
    if (found === null || found.result === null) throw new ApiError("CONFLICT");
    return Response.json(buildDropRoomOutcome(found.result), {
      headers: { "cache-control": "no-store" },
    });
  };
}
