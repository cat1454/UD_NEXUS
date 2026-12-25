import { RESEARCH_ADVISOR_MAX_PROJECTS, RESEARCH_PROJECT_MAX_STUDENTS } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createObjectStorage, type ObjectStorage } from "@ud-nexus/object-storage";

import { getPrisma } from "@/lib/db";

const DEFAULT_REINVITE_COOLDOWN_HOURS = 24;
const MS_PER_HOUR = 3_600_000;

function parseReinviteCooldownMs(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_REINVITE_COOLDOWN_HOURS * MS_PER_HOUR;
  }
  const hours = Number(raw);
  if (!Number.isFinite(hours) || hours < 0) {
    return DEFAULT_REINVITE_COOLDOWN_HOURS * MS_PER_HOUR;
  }
  return Math.round(hours * MS_PER_HOUR);
}

export const DEFAULT_RESEARCH_REINVITE_COOLDOWN_MS = parseReinviteCooldownMs(
  process.env.RESEARCH_REINVITE_COOLDOWN_HOURS,
);

/** Số nguyên dương từ biến môi trường; thiếu hoặc sai định dạng thì dùng mặc định theo quy định. */
export function parsePositiveInteger(raw: string | undefined, fallback: number): number {
  const value = Number(raw?.trim() || Number.NaN);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export interface ResearchDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly lockTimeoutMs: number;
  readonly reinviteCooldownMs?: number;
  /** Số đề tài một GVHD được hướng dẫn cùng lúc. */
  readonly advisorMaxProjects: number;
  /** Số sinh viên tối đa của một đề tài, tính cả chủ nhiệm. */
  readonly projectMaxStudents: number;
}

export const defaultResearchDeps: ResearchDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  lockTimeoutMs: 3_500,
  reinviteCooldownMs: DEFAULT_RESEARCH_REINVITE_COOLDOWN_MS,
  advisorMaxProjects: parsePositiveInteger(
    process.env.RESEARCH_ADVISOR_MAX_PROJECTS,
    RESEARCH_ADVISOR_MAX_PROJECTS,
  ),
  projectMaxStudents: parsePositiveInteger(
    process.env.RESEARCH_PROJECT_MAX_STUDENTS,
    RESEARCH_PROJECT_MAX_STUDENTS,
  ),
};

export interface ResearchReportDeps extends ResearchDeps {
  readonly storage: () => ObjectStorage;
}

let objectStorage: ObjectStorage | undefined;

// Tạo kho khi có request đầu tiên để `next build` không đòi cấu hình S3.
export const defaultResearchReportDeps: ResearchReportDeps = {
  ...defaultResearchDeps,
  storage: () => (objectStorage ??= createObjectStorage()),
};
