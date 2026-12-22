// Chữ và giá trị mặc định của biểu mẫu tin tuyển (T-425).
import type { TeamRecruitmentClosedReason } from "@ud-nexus/core";

import type { TeamRecruitment } from "./recruitment-client";

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const DEFAULT_APPLY_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export const RECRUITMENT_CLOSED_LABELS: Record<TeamRecruitmentClosedReason, string> = {
  CLOSED_BY_LEADER: "Trưởng nhóm đã đóng tin.",
  SLOTS_FILLED: "Đội đã nhận đủ số người cần.",
  TEAM_FULL: "Đội đã đủ số thành viên tối đa.",
  TEAM_WITHDRAWN: "Đội đã rút khỏi cuộc thi.",
  REGISTRATION_CLOSED: "Cuộc thi đã hết hạn đăng ký.",
  APPLY_DEADLINE_PASSED: "Tin đã quá hạn nhận đơn.",
};

/** Giá trị ô `datetime-local` theo giờ Việt Nam, không phụ thuộc múi giờ của máy. */
export function toVietnamInputValue(iso: string): string {
  return new Date(Date.parse(iso) + VIETNAM_OFFSET_MS).toISOString().slice(0, 16);
}

/** Ô `datetime-local` hiểu là giờ Việt Nam; trả `null` khi chưa nhập đủ. */
export function fromVietnamInputValue(value: string): string | null {
  const time = Date.parse(`${value}+07:00`);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

export interface RecruitmentDraft {
  readonly description: string;
  readonly neededAxis: string;
  readonly slots: string;
  readonly applyDeadline: string;
}

/** Mặc định tuyển 7 ngày nhưng không quá hạn đăng ký; làm tròn xuống phút để vừa ô nhập. */
export function newRecruitmentDraft(
  neededAxis: string | null,
  registrationDeadline: string,
  nowMs: number,
): RecruitmentDraft {
  const deadline = Math.min(nowMs + DEFAULT_APPLY_DAYS * DAY_MS, Date.parse(registrationDeadline));
  const rounded = Math.floor(deadline / MINUTE_MS) * MINUTE_MS;
  return {
    description: "",
    neededAxis: neededAxis ?? "TECH_DATA",
    slots: "1",
    applyDeadline: toVietnamInputValue(new Date(rounded).toISOString()),
  };
}

export function draftFromRecruitment(recruitment: TeamRecruitment): RecruitmentDraft {
  return {
    description: recruitment.description,
    neededAxis: recruitment.neededAxis,
    slots: String(recruitment.slots),
    applyDeadline: toVietnamInputValue(recruitment.applyDeadline),
  };
}
