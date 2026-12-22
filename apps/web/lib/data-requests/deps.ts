import { createObjectStorage, type ObjectStorage } from "@ud-nexus/object-storage";

import { getPrisma } from "@/lib/db";

import type { DataRequestDeps } from "./handlers";

let objectStorage: ObjectStorage | undefined;

export const dataRequestDeps: DataRequestDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  // Đọc cấu hình kho khi cần lần đầu để `next build` không đòi biến S3_*.
  storage: () => (objectStorage ??= createObjectStorage()),
};
