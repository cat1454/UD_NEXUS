// Gọi API tin tuyển thành viên từ trình duyệt (T-425): API-183 đến API-187.
import type { z } from "zod";

import { requestJson } from "./api-client";
import type {
  teamRecruitmentBodySchema,
  teamRecruitmentListSchema,
  teamRecruitmentSchema,
} from "./recruitment-endpoints";

export type RecruitmentListPage = z.output<typeof teamRecruitmentListSchema>;
export type RecruitingTeam = RecruitmentListPage["data"][number];
export type TeamRecruitment = z.output<typeof teamRecruitmentSchema>;
export type TeamRecruitmentInput = z.input<typeof teamRecruitmentBodySchema>;

export interface RecruitmentFilters {
  readonly competitionId: string;
  readonly neededAxis: string;
  readonly universityId: string;
  readonly minSlots: string;
}

export const EMPTY_RECRUITMENT_FILTERS: RecruitmentFilters = {
  competitionId: "",
  neededAxis: "",
  universityId: "",
  minSlots: "",
};

/** Bỏ bộ lọc trống để không gửi tham số rỗng làm API báo lỗi định dạng. */
export function recruitmentListPath(
  filters: RecruitmentFilters,
  page: number,
  size: number,
): string {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  for (const [key, value] of Object.entries(filters) as [string, string][]) {
    if (value !== "") params.set(key, value);
  }
  return `/api/v1/team-recruitments?${params.toString()}`;
}

export function listTeamRecruitments(
  filters: RecruitmentFilters,
  page: number,
  size: number,
  signal?: AbortSignal,
): Promise<RecruitmentListPage> {
  return requestJson(recruitmentListPath(filters, page, size), { signal });
}

const recruitmentPath = (teamId: string) => `/api/v1/teams/${teamId}/recruitment`;

export async function getTeamRecruitment(
  teamId: string,
  signal?: AbortSignal,
): Promise<TeamRecruitment | null> {
  const { recruitment } = await requestJson<{ readonly recruitment: TeamRecruitment | null }>(
    recruitmentPath(teamId),
    { signal },
  );
  return recruitment;
}

export function saveTeamRecruitment(
  teamId: string,
  body: TeamRecruitmentInput,
  mode: "create" | "update",
): Promise<TeamRecruitment> {
  const method = mode === "create" ? "POST" : "PATCH";
  return requestJson(recruitmentPath(teamId), { method, body });
}

export function closeTeamRecruitment(teamId: string): Promise<TeamRecruitment> {
  return requestJson(`${recruitmentPath(teamId)}/close`, { method: "POST" });
}
