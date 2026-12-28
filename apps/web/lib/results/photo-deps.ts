import { RATE_LIMIT_RULES } from "@ud-nexus/core";

import { accountWritePreflight } from "@/lib/auth/account-preflight";
import { deleteS3Object, getS3ObjectBytes, putS3Object } from "@/lib/competitions/storage";
import { getPrisma } from "@/lib/db";
import { defaultRateLimitDeps } from "@/lib/security/deps";

import type { ResultPhotoDeps } from "./photo-handlers";

export const defaultResultPhotoDeps: ResultPhotoDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  putObject: putS3Object,
  readObject: (key) => getS3ObjectBytes(key),
  deleteObject: deleteS3Object,
};

/** Kiểm phiên và đếm lượt trước khi đọc ảnh của API-227. */
export const resultPhotoPreflight = accountWritePreflight(RATE_LIMIT_RULES.resultPhoto, {
  prisma: defaultResultPhotoDeps.prisma,
  now: defaultResultPhotoDeps.now,
  limiter: defaultRateLimitDeps.limiter,
});
