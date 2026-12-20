import type { Prisma } from "./generated/prisma/client";

/** Chỉ áp dụng cho manifest bất biến, gồm cả phiên bản chính thức trước đó. */
export function officialFiles(
  snapshot: { fileId: string; objectKey?: string } | { objectKey: string },
): Prisma.SubmissionVersionWhereInput {
  return {
    source: { in: ["OFFICIAL", "LINK_FIX"] },
    content: { path: ["filesSnapshot"], array_contains: [snapshot] },
  };
}
