import {
  EDITOR_BRIDGE_CHANNEL,
  editorBridgeMessage,
  type EditorBridgeMessage,
} from "@ud-nexus/core";
import { verifySubmissionLinkWithNode } from "@ud-nexus/link-check";
import { createObjectStorage, type ObjectStorage } from "@ud-nexus/object-storage";

import { getPrisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";

import { createRedisSubmissionFieldLockStore, type SubmissionFieldLockStore } from "./field-locks";
import type { SubmissionDeps } from "./handlers";
import type { SubmitDeps } from "./submit-handlers";
import type { SubmissionFileDeps } from "./file-handlers";

let fieldLockStore: SubmissionFieldLockStore | undefined;

/**
 * Phát tin tới Realtime (namespace /editor, WS-20, WS-21). Redis lỗi thì ném ra để `notifySafely` của
 * handler ghi log mà không làm hỏng yêu cầu: dữ liệu đã commit, khóa vẫn đúng trong Redis, và Realtime
 * đối chiếu khóa định kỳ nên client vẫn thấy trạng thái đúng sau tối đa vài giây.
 */
async function publishEditorEvent(message: EditorBridgeMessage): Promise<void> {
  await getRedis().publish(EDITOR_BRIDGE_CHANNEL, editorBridgeMessage(message));
}

// Tạo kết nối Redis khi có request đầu tiên để `next build` không đòi REDIS_URL.
export const defaultSubmissionDeps: SubmissionDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  fieldLockStore: () => (fieldLockStore ??= createRedisSubmissionFieldLockStore(getRedis())),
  onFieldLockChanged: (event) =>
    publishEditorEvent({
      type: "field_lock_changed",
      submissionId: event.submissionId,
      fieldKey: event.fieldKey,
      lockedBy: event.lockedBy,
      lockedByUserId: event.lockedByUserId,
      expiresAt: event.expiresAt,
    }),
  onDraftUpdated: (event) =>
    publishEditorEvent({
      type: "draft_updated",
      submissionId: event.submissionId,
      fieldKeys: [...event.modifiedFieldKeys],
      version: event.version,
      updatedBy: event.updatedBy,
    }),
};

export const defaultSubmitDeps: SubmitDeps = {
  prisma: getPrisma,
  now: defaultSubmissionDeps.now,
  verifyLink: verifySubmissionLinkWithNode,
  redis: getRedis,
};

let objectStorage: ObjectStorage | undefined;

export const defaultSubmissionFileDeps: SubmissionFileDeps = {
  prisma: getPrisma,
  now: defaultSubmissionDeps.now,
  storage: () => (objectStorage ??= createObjectStorage()),
};
