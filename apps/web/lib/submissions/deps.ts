import { verifySubmissionLinkWithNode } from "@ud-nexus/link-check";
import { createObjectStorage, type ObjectStorage } from "@ud-nexus/object-storage";

import { getPrisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";

import { createRedisSubmissionFieldLockStore, type SubmissionFieldLockStore } from "./field-locks";
import type { SubmissionDeps } from "./handlers";
import type { SubmitDeps } from "./submit-handlers";
import type { SubmissionFileDeps } from "./file-handlers";

let fieldLockStore: SubmissionFieldLockStore | undefined;

// Tạo kết nối Redis khi có request đầu tiên để `next build` không đòi REDIS_URL.
// TODO(T-056): Khi namespace `/editor` của Realtime sẵn sàng, gắn `onFieldLockChanged` (WS-20)
// và `onDraftUpdated` (WS-21) vào đây.
export const defaultSubmissionDeps: SubmissionDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  fieldLockStore: () => (fieldLockStore ??= createRedisSubmissionFieldLockStore(getRedis())),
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
