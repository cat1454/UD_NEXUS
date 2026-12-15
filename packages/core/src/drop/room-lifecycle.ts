// Vòng đời phòng thảo luận (N03, QT5, QT6, T-071): giữ chỗ khi mất kết nối, câu hỏi gợi mở khi im lặng
// và ghim ý. Chỉ quy tắc thuần; Realtime giữ bộ hẹn giờ và ghi CSDL.
import { z } from "zod";

import { DROP_MESSAGE_MAX_LENGTH, dropRoomRefSchema } from "./room";
import { codePointLength } from "./text";

/** N03: giữ chỗ người mất kết nối trong từng này; quá hạn coi là rời phòng. */
export const DROP_RECONNECT_GRACE_MS = 60_000;
/** N03: phòng không có tin của người dùng lâu hơn mức này thì hiện câu hỏi gợi mở. */
export const DROP_SILENCE_MS = 90_000;
/** Chu kỳ Realtime quét phòng quá hạn giữ chỗ hoặc im lặng; cũng là độ trễ tối đa của hai mốc trên. */
export const DROP_ROOM_SWEEP_INTERVAL_MS = 1_000;
/**
 * Nhớ người đã từng vào phòng, dài hơn cả phiên thảo luận. Nhờ đó phân biệt được người rớt mạng do
 * tiến trình Realtime chết với người chưa vào phòng lần nào.
 */
export const DROP_JOINED_TTL_SECONDS = 15 * 60;

export function dropJoinedKey(participantId: string): string {
  return `drop:joined:${participantId}`;
}

/** WS-08: còn được vào lại tới hết mốc này. */
export function dropReconnectDeadline(disconnectedAt: Date): Date {
  return new Date(disconnectedAt.getTime() + DROP_RECONNECT_GRACE_MS);
}

export interface DropPromptQuestion {
  /** Thứ tự câu trong bộ câu hỏi của BTC, tính từ 1. */
  readonly questionId: number;
  readonly text: string;
}

/**
 * Câu kế tiếp trong `competitions.drop_prompt_questions` sau khi đã hiện `cursor` câu; `null` khi BTC
 * chưa soạn câu nào hoặc đã hỏi hết. Cột là JSONB tự do nên bỏ qua phần tử không lưu được thành tin.
 */
export function nextDropPrompt(questions: unknown, cursor: number): DropPromptQuestion | null {
  if (!Array.isArray(questions)) return null;
  const usable = questions
    .filter((question): question is string => typeof question === "string")
    .map((question) => question.trim())
    .filter((question) => question !== "" && codePointLength(question) <= DROP_MESSAGE_MAX_LENGTH);
  const text = usable[cursor];
  return text === undefined ? null : { questionId: cursor + 1, text };
}

/** Thân của `pin_message` (WS-07). */
export const dropPinMessageSchema = dropRoomRefSchema.extend({
  messageId: z.uuid().transform((id) => id.toLowerCase()),
  pinned: z.boolean(),
});
