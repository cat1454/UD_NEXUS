import { z } from "zod";

export const RESEARCH_REPORT_NOTE_MAX_LENGTH = 500;
export const RESEARCH_ACCEPTANCE_OUTCOMES = ["PASS", "FAIL"] as const;
export type ResearchAcceptanceOutcome = (typeof RESEARCH_ACCEPTANCE_OUTCOMES)[number];

/** Sự kiện dọn tệp báo cáo đã tải lên kho nhưng không được ghi vào hồ sơ (T-158). */
export const RESEARCH_REPORT_CLEANUP = "RESEARCH_REPORT_CLEANUP";
export const researchReportCleanupSchema = z.strictObject({
  objectKey: z.string().startsWith("research/").max(255),
});
