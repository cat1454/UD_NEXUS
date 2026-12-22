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

/** Một dòng `competition_organizers` chưa thu hồi (T-435). */
export interface CompetitionOrganizerGrant {
  readonly competitionId: string;
  readonly role: string;
}

/** Quyền theo phạm vi còn hiệu lực của một người dùng. */
export interface AccessGrants {
  readonly organizerUnits: readonly OrganizerUnitGrant[];
  readonly competitionOrganizers: readonly CompetitionOrganizerGrant[];
  readonly judgeCompetitionIds: readonly string[];
  readonly mentorCompetitionIds: readonly string[];
}

export const NO_SCOPED_GRANTS: AccessGrants = Object.freeze({
  organizerUnits: Object.freeze([]),
  competitionOrganizers: Object.freeze([]),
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
    })
  /**
   * BTC theo từng cuộc thi (T-435): Chủ trì đơn vị là Chủ trì mọi cuộc thi của đơn vị; Cộng tác viên đơn
   * vị chỉ có quyền ở cuộc thi được giao. API chuyển từ `organizerUnit`, `competition` sang phạm vi này
   * ở T-436 và T-437.
   */
  | (ScopedRuleOptions & {
      readonly scope: "competitionOrganizer";
      readonly competition: CompetitionRef;
      readonly roles: readonly OrganizerMemberRole[];
    });

type ScopedAccessRule = Exclude<AccessRule, { readonly scope: "system" }>;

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

/** Vai trò có được nhờ nhận lời mời của đúng cuộc thi. */
function invitedRolesIn(grants: AccessGrants, competition: CompetitionRef): CompetitionRole[] {
  const roles: CompetitionRole[] = [];
  if (grants.judgeCompetitionIds.includes(competition.id)) roles.push("JUDGE");
  if (grants.mentorCompetitionIds.includes(competition.id)) roles.push("MENTOR");
  return roles;
}

/** Vai trò BTC của người gọi ở đúng một cuộc thi; không tính Cộng tác viên đơn vị chưa được giao. */
function competitionOrganizerRolesIn(
  grants: AccessGrants,
  competition: CompetitionRef,
): OrganizerMemberRole[] {
  const isUnitLead = organizerRolesIn(grants, competition.organizerUnitId).includes("LEAD");
  return ORGANIZER_MEMBER_ROLES.filter(
    (role) =>
      (role === "LEAD" && isUnitLead) ||
      grants.competitionOrganizers.some(
        (grant) => grant.competitionId === competition.id && grant.role === role,
      ),
  );
}

/** Vai trò BTC cao nhất ở một cuộc thi, dùng khi ghi nhật ký; `null` khi không thuộc BTC. */
export function highestCompetitionOrganizerRole(
  grants: AccessGrants,
  competition: CompetitionRef,
): OrganizerMemberRole | null {
  const roles = competitionOrganizerRolesIn(grants, competition);
  return ORGANIZER_MEMBER_ROLES.find((role) => roles.includes(role)) ?? null;
}

function heldRoles(principal: Principal, rule: ScopedAccessRule): readonly CompetitionRole[] {
  switch (rule.scope) {
    case "organizerUnit":
      return organizerRolesIn(principal.grants, rule.organizerUnitId);
    case "competition":
      return competitionRolesIn(principal.grants, rule.competition);
    case "competitionOrganizer":
      // Giám khảo, Cố vấn đã ở trong phạm vi cuộc thi nên thiếu quyền là 403, không phải 404.
      return [
        ...competitionOrganizerRolesIn(principal.grants, rule.competition),
        ...invitedRolesIn(principal.grants, rule.competition),
      ];
  }
}

/** Mọi vai trò của người gọi ở một cuộc thi. */
function competitionRolesIn(grants: AccessGrants, competition: CompetitionRef): CompetitionRole[] {
  return [
    ...organizerRolesIn(grants, competition.organizerUnitId),
    ...invitedRolesIn(grants, competition),
  ];
}

/**
 * Quyết định truy cập theo hợp đồng phân quyền (N14, U10): khớp vai trò → ALLOW; có vai trò trong
 * phạm vi nhưng không đủ, hoặc tài nguyên công khai → FORBIDDEN; ngoài phạm vi → NOT_FOUND để không
 * lộ sự tồn tại (chống IDOR). Mặc định từ chối: vai trò lạ không khớp gì.
 */
export function decideAccess(principal: Principal, rule: AccessRule): AccessDecision {
  if (hasSystemRole(principal, rule.systemRoles)) return "ALLOW";
  if (rule.scope === "system") return "FORBIDDEN";

  const held = heldRoles(principal, rule);
  const required: readonly CompetitionRole[] = rule.roles;
  if (held.some((role) => required.includes(role))) return "ALLOW";
  return held.length > 0 || rule.isPublic === true ? "FORBIDDEN" : "NOT_FOUND";
}

/** Như {@link decideAccess} nhưng ném `ApiError` FORBIDDEN (403) hoặc NOT_FOUND (404) khi bị từ chối. */
export function assertAccess(principal: Principal, rule: AccessRule): void {
  const decision = decideAccess(principal, rule);
  if (decision !== "ALLOW") throw new ApiError(decision);
}
