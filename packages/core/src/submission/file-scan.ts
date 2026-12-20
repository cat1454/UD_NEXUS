import { z } from "zod";

export const SUBMISSION_FILE_SCAN = "SUBMISSION_FILE_SCAN";
export const SUBMISSION_FILE_SCAN_KEY_PREFIX = "submission-file:scan:";
export const submissionFileScanSchema = z.strictObject({ fileId: z.uuid() });
