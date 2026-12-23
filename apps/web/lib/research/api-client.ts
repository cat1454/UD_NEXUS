// Gọi API đề tài NCKH từ trình duyệt (SC-42 đến SC-46, T-164).
import type { ResearchAcceptanceOutcome } from "@ud-nexus/core/research";

import { requestJson } from "@/lib/teams/api-client";

import type { ResearchProjectDetail, ResearchProjectListItem } from "./read-endpoints";

export type { ResearchProjectDetail, ResearchProjectListItem };

export interface ResearchPage<T> {
  readonly data: readonly T[];
  readonly meta: {
    readonly page: number;
    readonly size: number;
    readonly total: number;
    readonly totalPages: number;
  };
}

export interface ResearchPerson {
  readonly userId: string;
  readonly displayName: string;
  readonly universityId: string | null;
}

export interface ResearchUnit {
  readonly unitId: string;
  readonly name: string;
}

export interface ResearchInvitation {
  readonly inviteId: string;
  readonly projectId: string;
  readonly projectTitle: string;
  readonly inviterName: string;
}

export interface ProposalInput {
  readonly title: string;
  readonly summary: string;
  readonly question: string | null;
  readonly objective: string | null;
  readonly method: string | null;
  readonly advisorId: string | null;
  readonly unitId: string | null;
}

const BASE = "/api/v1/research-projects";
const LOOKUP_SIZE = 5;
const MAX_INVITATIONS = 50;

const projectPath = (id: string) => `${BASE}/${encodeURIComponent(id)}`;

/** Bỏ tham số trống để API không báo lỗi định dạng. */
export function withQuery(path: string, params: Readonly<Record<string, string | number>>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== "") query.set(key, String(value));
  }
  return `${path}?${query.toString()}`;
}

export const researchReportPath = (id: string) => `${projectPath(id)}/report`;

export function listResearchProjects(
  params: { status: string; role: string; page: number; size: number },
  signal?: AbortSignal,
): Promise<ResearchPage<ResearchProjectListItem>> {
  return requestJson(withQuery(BASE, params), { signal });
}

/** Đề tài liên kết với một đội mà người gọi đọc được ở cả hai phía (QT16). */
export function listTeamResearchProjects(teamId: string, signal?: AbortSignal) {
  return requestJson<ResearchPage<ResearchProjectListItem>>(withQuery(BASE, { teamId }), {
    signal,
  });
}

/** API-146: đã có đội cho cặp đề tài và cuộc thi thì trả lại đội cũ (QT17). */
export function createCompetitionDraft(id: string, competitionId: string) {
  return requestJson<{ readonly teamId: string }>(`${projectPath(id)}/competition-drafts`, {
    method: "POST",
    body: { competitionId },
  });
}

/** API-147: đã có đề tài từ đội này thì trả lại đề tài cũ (QT17). */
export function createResearchDraftFromTeam(teamId: string, projectSummary: string | null) {
  return requestJson<{ readonly projectId: string }>(
    `/api/v1/teams/${encodeURIComponent(teamId)}/research-draft`,
    { method: "POST", body: projectSummary === null ? {} : { projectSummary } },
  );
}

export function getResearchProject(
  id: string,
  signal?: AbortSignal,
): Promise<ResearchProjectDetail> {
  return requestJson(projectPath(id), { signal });
}

export function createResearchProject(body: { title: string; summary: string }) {
  return requestJson<{ readonly id: string }>(BASE, { method: "POST", body });
}

export function updateResearchProject(id: string, body: ProposalInput) {
  return requestJson<unknown>(projectPath(id), { method: "PATCH", body });
}

export function submitResearchProject(id: string) {
  return requestJson<{ readonly expiredInvitations: number }>(`${projectPath(id)}/submit`, {
    method: "POST",
  });
}

export function decideAsAdvisor(id: string, accept: boolean, reason: string) {
  const body = accept ? { accept } : { accept, reason };
  return requestJson<unknown>(`${projectPath(id)}/advisor-decision`, { method: "POST", body });
}

export function decideAsUnit(id: string, approve: boolean, reason: string) {
  const body = approve ? { approve } : { approve, reason };
  return requestJson<unknown>(`${projectPath(id)}/unit-decision`, { method: "POST", body });
}

export function submitResearchReport(id: string, file: File, note: string) {
  const body = new FormData();
  body.set("file", file);
  if (note.trim() !== "") body.set("note", note.trim());
  return requestJson<unknown>(researchReportPath(id), { method: "POST", body });
}

export function recordResearchAcceptance(
  id: string,
  outcome: ResearchAcceptanceOutcome,
  comment: string,
) {
  return requestJson<unknown>(`${projectPath(id)}/acceptance`, {
    method: "POST",
    body: { outcome, comment },
  });
}

export function searchResearchAdvisors(q: string, signal?: AbortSignal) {
  return requestJson<ResearchPage<ResearchPerson>>(
    withQuery(`${BASE}/advisors`, { q: q.trim(), size: LOOKUP_SIZE }),
    { signal },
  );
}

export function searchResearchUnits(keyword: string, signal?: AbortSignal) {
  return requestJson<ResearchPage<ResearchUnit>>(
    withQuery(`${BASE}/units`, { keyword: keyword.trim(), size: LOOKUP_SIZE }),
    { signal },
  );
}

export function searchResearchCandidates(id: string, q: string, signal?: AbortSignal) {
  return requestJson<ResearchPage<ResearchPerson>>(
    withQuery(`${projectPath(id)}/candidates`, { q: q.trim(), size: LOOKUP_SIZE }),
    { signal },
  );
}

export function inviteResearchMember(id: string, userId: string) {
  return requestJson<unknown>(`${projectPath(id)}/invitations`, {
    method: "POST",
    body: { userId },
  });
}

export function listMyResearchInvitations(signal?: AbortSignal) {
  return requestJson<ResearchPage<ResearchInvitation>>(
    withQuery("/api/v1/me/research-invitations", { size: MAX_INVITATIONS }),
    { signal },
  );
}

export function respondResearchInvitation(invitation: ResearchInvitation, accept: boolean) {
  return requestJson<unknown>(
    `${projectPath(invitation.projectId)}/invitations/${encodeURIComponent(invitation.inviteId)}`,
    { method: "PATCH", body: { accept } },
  );
}
