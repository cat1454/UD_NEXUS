import { z } from "zod";

export const SUBMISSION_FILE_CLEANUP = "SUBMISSION_FILE_CLEANUP";
export const submissionFileCleanupSchema = z.strictObject({
  storageKey: z.string().min(1).max(255),
});
