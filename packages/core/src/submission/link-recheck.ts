import { z } from "zod";

import { SUBMISSION_LINK_CHECK_STATUSES } from "./constants";

export const SUBMISSION_LINK_FIX_WINDOW_MS = 24 * 60 * 60 * 1000;
export const SUBMISSION_LINK_RECHECK_EVENT = "SUBMISSION_LINK_RECHECK";
export const SUBMISSION_LINK_FIX_EXPIRE_EVENT = "SUBMISSION_LINK_FIX_EXPIRE";

export const submissionLinkRecheckEventSchema = z.strictObject({
  submissionId: z.uuid(),
  submittedVersion: z.number().int().positive(),
});

export const submissionLinkFixExpireEventSchema = z.strictObject({
  submissionId: z.uuid(),
  deadline: z.iso.datetime(),
});

export const officialLinkSchema = z.object({
  linkId: z.uuid(),
  fieldKey: z.string(),
  url: z.string(),
});

export const officialLinksManifestSchema = z.looseObject({
  linksSnapshot: z.array(officialLinkSchema),
  filesSnapshot: z.array(
    z.object({
      fileId: z.uuid(),
      objectKey: z.string(),
      sha256: z.string(),
      originalName: z.string(),
    }),
  ),
});

export const officialLinkCheckItemSchema = officialLinkSchema.extend({
  checkStatus: z.enum(SUBMISSION_LINK_CHECK_STATUSES).exclude(["PENDING"]),
  failureReason: z.string().nullable(),
  checkedAt: z.iso.datetime(),
});

export const officialLinkCheckSchema = z.object({
  version: z.number().int().positive(),
  links: z.array(officialLinkCheckItemSchema),
  expiredAt: z.iso.datetime().optional(),
});

export function isLinkFixWindowOpen(deadline: Date, now: Date): boolean {
  return now <= deadline;
}
