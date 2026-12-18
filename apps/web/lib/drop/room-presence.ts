// Ai đang trực tuyến trong phòng: khóa Redis do Realtime ghi (dropPresenceKey), Web chỉ đọc (T-070).
import { dropPresenceKey } from "@ud-nexus/core";
import type Redis from "ioredis";
import { logDiagnostic } from "@/lib/api/telemetry";

/**
 * Redis lỗi thì coi như không ai trực tuyến và ghi log: mất cờ trực tuyến không được làm người dùng
 * mất khả năng tải lại phòng đang thảo luận.
 */
export async function readOnlineParticipants(
  redis: () => Redis,
  participantIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (participantIds.length === 0) return new Set();
  try {
    const values = await redis().mget(participantIds.map(dropPresenceKey));
    return new Set(participantIds.filter((_, index) => values[index] !== null));
  } catch (error) {
    logDiagnostic("Không đọc được trạng thái trực tuyến của phòng trên Redis", { error });
    return new Set();
  }
}
