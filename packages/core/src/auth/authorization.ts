// Hàm bảo vệ phân quyền dùng chung cho Route Handler (Web) và Socket.IO (Realtime) (N14, T-029).
// Kiểm theo 2 lớp: vai trò hệ thống (`users.system_role`) và vai trò theo phạm vi (BTC theo đơn vị,
// Giám khảo/Cố vấn theo cuộc thi). Hàm thuần: phía app tự tra quyền trong CSDL rồi truyền vào.
import { ApiError } from "../api/errors";

export const SYSTEM_ROLES = ["STUDENT", "STAFF", "ADMIN"] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

/** Vai trò sinh viên: chỉ vai trò này được tạo đội (QT3) và tham gia Phiên ghép đội (QT1). */
export const STUDENT_SYSTEM_ROLE: SystemRole = "STUDENT";

export const ORGANIZER_MEMBER_ROLES = ["LEAD", "COLLABORATOR"] as const;
export type OrganizerMemberRole = (typeof ORGANIZER_MEMBER_ROLES)[number];

/** Vai trò trong một cuộc thi: BTC lấy theo đơn vị chủ quản của cuộc thi, Giám khảo, Cố vấn. */
export type CompetitionRole = OrganizerMemberRole | "JUDGE" | "MENTOR";

/** Một dòng `organizer_members` chưa thu hồi. `role` giữ dạng chuỗi như trong CSDL. */
export interface OrganizerUnitGrant {
  readonly organizerUnitId: string;
  readonly role: string;
}

/** Quyền theo phạm vi còn hiệu lực của một người dùng. */
export interface AccessGrants {
  readonly organizerUnits: readonly OrganizerUnitGrant[];
  readonly judgeCompetitionIds: readonly string[];
  readonly mentorCompetitionIds: readonly string[];
}

export const NO_SCOPED_GRANTS: AccessGrants = Object.freeze({
  organizerUnits: Object.freeze([]),
  judgeCompetitionIds: Object.freeze([]),
  mentorCompetitionIds: Object.freeze([]),
});

/** Người gọi đã xác thực: phiên HTTP hoặc socket. */
export interface Principal {
  readonly userId: string;
  readonly systemRole: string;
  readonly grants: AccessGrants;
}

/** Cuộc thi cần kiểm; `organizerUnitId` lấy từ CSDL, không lấy từ đầu vào của người gọi. */
export interface CompetitionRef {
  readonly id: string;
  readonly organizerUnitId: string;
}

interface ScopedRuleOptions {
  /** Vai trò hệ thống được phép mà không cần vai trò theo phạm vi; mặc định không có (ADMIN cũng không). */
  readonly systemRoles?: readonly SystemRole[];
  /**
   * Tài nguyên ai cũng xem được (cuộc thi đã công bố...). Người ngoài phạm vi khi đó nhận 403 thay vì
   * 404, vì giấu sự tồn tại không còn ý nghĩa.
   */
  readonly isPublic?: boolean;
}

export type AccessRule =
  | { readonly scope: "system"; readonly systemRoles: readonly SystemRole[] }
  | (ScopedRuleOptions & {
      readonly scope: "organizerUnit";
      readonly organizerUnitId: string;
      readonly roles: readonly OrganizerMemberRole[];
    })
  | (ScopedRuleOptions & {
      readonly scope: "competition";
      readonly competition: CompetitionRef;
      readonly roles: readonly CompetitionRole[];
    });

export type AccessDecision = "ALLOW" | "FORBIDDEN" | "NOT_FOUND";

function hasSystemRole(principal: Principal, roles: readonly SystemRole[] | undefined): boolean {
  return roles?.some((role) => role === principal.systemRole) ?? false;
}

/** Vai trò BTC của người gọi ở một đơn vị; vai trò lạ trong dữ liệu bị bỏ qua. */
function organizerRolesIn(grants: AccessGrants, organizerUnitId: string): OrganizerMemberRole[] {
  return ORGANIZER_MEMBER_ROLES.filter((role) =>
    grants.organizerUnits.some(
      (grant) => grant.organizerUnitId === organizerUnitId && grant.role === role,
    ),
  );
}

/** Mọi vai trò của người gọi ở một cuộc thi. */
function competitionRolesIn(grants: AccessGrants, competition: CompetitionRef): CompetitionRole[] {
  const roles: CompetitionRole[] = organizerRolesIn(grants, competition.organizerUnitId);
  if (grants.judgeCompetitionIds.includes(competition.id)) roles.push("JUDGE");
  if (grants.mentorCompetitionIds.includes(competition.id)) roles.push("MENTOR");
  return roles;
}

/**
 * Quyết định truy cập theo hợp đồng phân quyền (N14, U10): khớp vai trò → ALLOW; có vai trò trong
 * phạm vi nhưng không đủ, hoặc tài nguyên công khai → FORBIDDEN; ngoài phạm vi → NOT_FOUND để không
 * lộ sự tồn tại (chống IDOR). Mặc định từ chối: vai trò lạ không khớp gì.
 */
export function decideAccess(principal: Principal, rule: AccessRule): AccessDecision {
  if (hasSystemRole(principal, rule.systemRoles)) return "ALLOW";
  if (rule.scope === "system") return "FORBIDDEN";

  const held: readonly CompetitionRole[] =
    rule.scope === "organizerUnit"
      ? organizerRolesIn(principal.grants, rule.organizerUnitId)
      : competitionRolesIn(principal.grants, rule.competition);
  const required: readonly CompetitionRole[] = rule.roles;
  if (held.some((role) => required.includes(role))) return "ALLOW";
  return held.length > 0 || rule.isPublic === true ? "FORBIDDEN" : "NOT_FOUND";
}

/** Như {@link decideAccess} nhưng ném `ApiError` FORBIDDEN (403) hoặc NOT_FOUND (404) khi bị từ chối. */
export function assertAccess(principal: Principal, rule: AccessRule): void {
  const decision = decideAccess(principal, rule);
  if (decision !== "ALLOW") throw new ApiError(decision);
}
