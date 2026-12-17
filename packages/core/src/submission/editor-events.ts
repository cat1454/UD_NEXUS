// Hợp đồng Socket.IO namespace /editor và cầu Web → Realtime qua Redis Pub/Sub (WS-18 → WS-21, T-056).
// Web phát sau khi giao dịch đã commit (API-29, API-30, API-31, API-33); mọi tiến trình Realtime nghe
// kênh này và phát cục bộ cho socket của mình, nên không ai nhận hai lần.
import { z } from "zod";

import { SUBMISSION_FIELD_KEY_PATTERN } from "./draft";

export const EDITOR_NAMESPACE = "/editor";

export const EDITOR_EVENTS = {
  joinSubmission: "join_submission",
  lockHeartbeat: "lock_heartbeat",
  fieldLockChanged: "field_lock_changed",
  draftUpdated: "draft_updated",
} as const;

/** Kênh Redis Pub/Sub, không phải tên phòng Socket.IO. */
export const EDITOR_BRIDGE_CHANNEL = "submission:editor-events";

/** Chu kỳ Realtime đối chiếu khóa trong Redis để phát khóa hết hạn và bù tin bị lỡ. */
export const EDITOR_LOCK_RECONCILE_INTERVAL_MS = 5_000;

/** Phòng Socket.IO của một bài nộp: chỉ socket đã qua kiểm tra thành viên đội mới vào được. */
export function editorSubmissionRoom(submissionId: string): string {
  return `submission-editor:${submissionId.trim().toLowerCase()}`;
}

const submissionIdSchema = z.uuid().transform((value) => value.toLowerCase());
const fieldKeySchema = z.string().regex(SUBMISSION_FIELD_KEY_PATTERN);

export const editorJoinSubmissionSchema = z.object({ submissionId: submissionIdSchema });
export const editorLockHeartbeatSchema = z.object({
  editorId: z.uuid().optional(),
  submissionId: submissionIdSchema,
  fieldKey: fieldKeySchema,
});

/** WS-20. `submissionId` là phần bổ sung để client mở nhiều bài nộp không lẫn khóa. */
export interface FieldLockChangedPayload {
  readonly submissionId: string;
  readonly fieldKey: string;
  readonly lockedBy: string | null;
  readonly expiresAt: string | null;
}

/** WS-21, phát riêng cho từng trường đã đổi. */
export interface DraftUpdatedPayload {
  readonly submissionId: string;
  readonly fieldKey: string;
  readonly version: number;
  readonly updatedBy: string;
}

const bridgeMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("field_lock_changed"),
    submissionId: submissionIdSchema,
    fieldKey: fieldKeySchema,
    lockedBy: z.string().nullable(),
    lockedByUserId: z.string().nullable(),
    expiresAt: z.string().nullable(),
  }),
  z.object({
    type: z.literal("draft_updated"),
    submissionId: submissionIdSchema,
    fieldKeys: z.array(fieldKeySchema),
    version: z.number().int().nonnegative(),
    updatedBy: z.string(),
  }),
]);

export type EditorBridgeMessage = z.infer<typeof bridgeMessageSchema>;

export function editorBridgeMessage(message: EditorBridgeMessage): string {
  return JSON.stringify(message);
}

/** Đọc thân tin; sai định dạng thì trả `null` để nơi nghe ghi log và bỏ qua. */
export function parseEditorBridgeMessage(raw: string): EditorBridgeMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = bridgeMessageSchema.safeParse(parsed);
  return result.success ? result.data : null;
}
