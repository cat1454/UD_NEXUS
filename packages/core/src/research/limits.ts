// Giới hạn đề tài NCKH sinh viên theo Quyết định 3226/QĐ-ĐHĐN ngày 21/9/2020 (QT13, QT14).
import type { ResearchProjectStatus } from "./state-machine";

/** Điều 21: một người hướng dẫn tối đa 2 đề tài trong cùng thời gian. */
export const RESEARCH_ADVISOR_MAX_PROJECTS = 2;
/** Chương II: một đề tài không quá 5 sinh viên, tính cả chủ nhiệm. */
export const RESEARCH_PROJECT_MAX_STUDENTS = 5;

/** Đề tài tính vào giới hạn của GVHD: từ khi GVHD đồng ý tới khi nghiệm thu xong. */
export const RESEARCH_ADVISING_STATUSES = [
  "AWAITING_UNIT",
  "ACTIVE",
  "AWAITING_ACCEPTANCE",
] as const satisfies readonly ResearchProjectStatus[];

export function isAdvisorAtCapacity(advisingCount: number, maxProjects: number): boolean {
  return advisingCount >= maxProjects;
}

/** `acceptedCount` là số cộng sự đã nhận lời, chưa tính chủ nhiệm. */
export function isResearchTeamFull(acceptedCount: number, maxStudents: number): boolean {
  return acceptedCount + 1 >= maxStudents;
}
