import type {
  InviteOrganizerMemberInput,
  OrganizerMemberRole,
  OrganizerUnitStatus,
  OrganizerUnitType,
} from "./portal-schemas";
import type { UnitEvidenceFile } from "@/lib/organizer-units/files";

export interface UniversityOption {
  id: string;
  code: string;
  name: string;
}

export interface OrganizerUnitItem {
  id: string;
  /** null: đơn vị cấp Đại học Đà Nẵng. */
  universityId: string | null;
  parentUnit?: { id: string; name: string } | null;
  name: string;
  unitType: OrganizerUnitType;
  contactName: string;
  contactEmail: string;
  evidenceUrl: string | null;
  evidenceFile?: UnitEvidenceFile | null;
  logoUrl?: string | null;
  status: OrganizerUnitStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  submittedAt?: string;
  /** `null`: hồ sơ không ở diện tự duyệt. */
  autoApproveAt?: string | null;
  suspendedAt?: string | null;
  suspendedReason?: string | null;
  role: OrganizerMemberRole;
}

export interface OrganizerMemberItem {
  userId: string;
  displayName: string;
  role: OrganizerMemberRole;
  createdAt: string;
}

export interface OrganizerInvitationItem {
  invitationId: string;
  email: string;
  role: OrganizerMemberRole | null;
  status: string;
  expiresAt: string;
}

export interface InvitationPreview {
  kind: "JUDGE" | "MENTOR" | "ORGANIZER_MEMBER";
  targetName: string;
  expiresAt: string;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  /** Cách khắc phục do máy chủ gợi ý. */
  readonly hint?: string;

  constructor(status: number, code: string, message: string, hint?: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.hint = hint;
  }
}

async function fetchSessionCsrfToken(): Promise<string> {
  const sessionResponse = await fetch("/api/v1/auth/session", {
    credentials: "include",
  });
  if (!sessionResponse.ok) {
    throw new ApiClientError(
      401,
      "UNAUTHENTICATED",
      "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
    );
  }
  const session = (await sessionResponse.json().catch(() => null)) as { csrfToken?: string } | null;
  if (!session?.csrfToken) {
    throw new ApiClientError(
      401,
      "UNAUTHENTICATED",
      "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
    );
  }
  return session.csrfToken;
}

export async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const method = (init.method ?? "GET").toUpperCase();
  // Với FormData, trình duyệt tự đặt Content-Type kèm boundary.
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (method !== "GET" && method !== "HEAD" && !headers.has("X-CSRF-Token")) {
    const csrf = await fetchSessionCsrfToken();
    headers.set("X-CSRF-Token", csrf);
  }

  const response = await fetch(url, {
    ...init,
    headers,
    credentials: "include",
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const payload = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
    message?: string;
    hint?: string;
  } | null;

  if (!response.ok) {
    const code = payload?.error?.code ?? "REQUEST_FAILED";
    const message =
      payload?.error?.message ?? payload?.message ?? `Yêu cầu thất bại (${response.status})`;
    throw new ApiClientError(response.status, code, message, payload?.hint);
  }

  return payload as T;
}

export async function listUniversities(): Promise<UniversityOption[]> {
  const data = await requestJson<{ items?: UniversityOption[] } | UniversityOption[]>(
    "/api/v1/universities",
  );
  return Array.isArray(data) ? data : (data.items ?? []);
}

export async function listMyOrganizerUnits(): Promise<OrganizerUnitItem[]> {
  const data = await requestJson<{ data?: OrganizerUnitItem[]; items?: OrganizerUnitItem[] }>(
    "/api/v1/organizer/units",
  );
  return data.data ?? data.items ?? [];
}

interface OrganizerUnitInput {
  universityId: string | null;
  parentUnitId: string;
  name: string;
  unitType: OrganizerUnitType;
  contactName: string;
  contactEmail: string;
  evidenceUrl?: string | undefined;
  evidenceFile?: File | undefined;
}

/** Có tệp minh chứng thì gửi multipart, còn lại gửi JSON. */
function unitProfileBody({ evidenceFile, ...profile }: Partial<OrganizerUnitInput>) {
  if (evidenceFile === undefined) return JSON.stringify(profile);
  const form = new FormData();
  form.set("profile", JSON.stringify(profile));
  form.set("evidence", evidenceFile);
  return form;
}

export async function createOrganizerUnit(input: OrganizerUnitInput): Promise<OrganizerUnitItem> {
  return requestJson<OrganizerUnitItem>("/api/v1/organizer/units", {
    method: "POST",
    body: unitProfileBody(input),
  });
}

export async function updateOrganizerUnit(
  unitId: string,
  input: Partial<OrganizerUnitInput>,
): Promise<OrganizerUnitItem> {
  return requestJson<OrganizerUnitItem>(`/api/v1/organizer/units/${encodeURIComponent(unitId)}`, {
    method: "PATCH",
    body: unitProfileBody(input),
  });
}

const unitLogoPath = (unitId: string) =>
  `/api/v1/organizer/units/${encodeURIComponent(unitId)}/logo`;

export async function uploadUnitLogo(unitId: string, file: File): Promise<{ logoUrl: string }> {
  const body = new FormData();
  body.set("file", file);
  return requestJson(unitLogoPath(unitId), { method: "PUT", body });
}

export async function deleteUnitLogo(unitId: string): Promise<void> {
  await requestJson(unitLogoPath(unitId), { method: "DELETE" });
}

export async function listOrganizerMembers(unitId: string): Promise<{
  members: OrganizerMemberItem[];
  invitations: OrganizerInvitationItem[];
}> {
  return requestJson(`/api/v1/organizer/units/${encodeURIComponent(unitId)}/members`);
}

export async function inviteOrganizerMember(
  unitId: string,
  input: InviteOrganizerMemberInput,
): Promise<unknown> {
  return requestJson(`/api/v1/organizer/units/${encodeURIComponent(unitId)}/member-invitations`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateOrganizerMemberRole(
  unitId: string,
  userId: string,
  role: OrganizerMemberRole,
): Promise<unknown> {
  return requestJson(
    `/api/v1/organizer/units/${encodeURIComponent(unitId)}/members/${encodeURIComponent(userId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ role }),
    },
  );
}

export async function revokeOrganizerMember(unitId: string, userId: string): Promise<void> {
  await requestJson(
    `/api/v1/organizer/units/${encodeURIComponent(unitId)}/members/${encodeURIComponent(userId)}`,
    { method: "DELETE" },
  );
}

export async function previewInvitation(token: string): Promise<InvitationPreview> {
  return requestJson<InvitationPreview>(`/api/v1/invitations/${encodeURIComponent(token)}`);
}

export async function acceptInvitation(token: string): Promise<{ accepted: boolean }> {
  return requestJson<{ accepted: boolean }>(
    `/api/v1/invitations/${encodeURIComponent(token)}/accept`,
    { method: "POST" },
  );
}

export interface ParentUnitOption {
  id: string;
  name: string;
}

export async function listParentUnits(
  unitType: OrganizerUnitType,
  universityId: string | null,
): Promise<ParentUnitOption[]> {
  const query = new URLSearchParams({
    unitType,
    ...(universityId === null ? {} : { universityId }),
  });
  const { data } = await requestJson<{ data: ParentUnitOption[] }>(
    `/api/v1/organizer/parent-units?${query}`,
  );
  return data;
}

export interface ChildUnitItem {
  id: string;
  name: string;
  unitType: OrganizerUnitType;
  contactName: string;
  contactEmail: string;
  evidenceUrl: string | null;
  evidenceFile?: UnitEvidenceFile | null;
  logoUrl?: string | null;
  status: OrganizerUnitStatus;
  reviewNote: string | null;
  submittedAt: string;
  /** `null` khi hồ sơ không chờ, hoặc đơn vị quản lý đang bị tạm dừng. */
  autoApproveAt: string | null;
}

export interface ChildUnitPage {
  data: ChildUnitItem[];
  meta: { page: number; total: number; totalPages: number };
}

const childUnitsPath = (unitId: string) =>
  `/api/v1/organizer/units/${encodeURIComponent(unitId)}/child-units`;

export async function listChildUnits(
  unitId: string,
  { status, page }: { status?: OrganizerUnitStatus; page: number },
): Promise<ChildUnitPage> {
  const query = new URLSearchParams({ page: String(page), ...(status ? { status } : {}) });
  return requestJson(`${childUnitsPath(unitId)}?${query}`);
}

export async function reviewChildUnit(
  unitId: string,
  childUnitId: string,
  input: { decision: "APPROVE" | "REJECT" | "NEEDS_INFO"; reason: string },
): Promise<ChildUnitItem> {
  return requestJson(`${childUnitsPath(unitId)}/${encodeURIComponent(childUnitId)}/review`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export interface CompetitionOrganizerList {
  organizers: OrganizerMemberItem[];
  invitations: OrganizerInvitationItem[];
  canManage: boolean;
}

const competitionPath = (competitionId: string) =>
  `/api/v1/organizer/competitions/${encodeURIComponent(competitionId)}`;

export async function listCompetitionOrganizers(competitionId: string) {
  const { organizers, invitations, canManage } = await requestJson<CompetitionOrganizerList>(
    `${competitionPath(competitionId)}/organizers`,
  );
  return { members: organizers, invitations, canManage };
}

export async function inviteCompetitionOrganizer(
  competitionId: string,
  input: InviteOrganizerMemberInput,
): Promise<unknown> {
  return requestJson(`${competitionPath(competitionId)}/organizer-invitations`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function assignCompetitionOrganizer(
  competitionId: string,
  userId: string,
  role: OrganizerMemberRole,
): Promise<unknown> {
  return requestJson(`${competitionPath(competitionId)}/organizers/${encodeURIComponent(userId)}`, {
    method: "PUT",
    body: JSON.stringify({ role }),
  });
}

export async function revokeCompetitionOrganizer(
  competitionId: string,
  userId: string,
): Promise<void> {
  await requestJson(`${competitionPath(competitionId)}/organizers/${encodeURIComponent(userId)}`, {
    method: "DELETE",
  });
}
