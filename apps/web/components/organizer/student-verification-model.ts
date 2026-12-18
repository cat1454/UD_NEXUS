// Hàm thuần và kiểu dữ liệu cho màn hình BTC xác minh sinh viên dùng email cá nhân (B12, SC-25).
import {
  STUDENT_VERIFICATION_REASON_MAX_LENGTH,
  canCompetitionVerifyStudents,
  studentVerificationDecisionBodySchema,
  type StudentVerificationDecision,
  type TeamMemberRole,
} from "@ud-nexus/core";

export interface DeclaredUniversitySummary {
  readonly id: string;
  readonly code: string;
  readonly name: string;
}

export interface UnverifiedStudentTeamSummary {
  readonly id: string;
  readonly name: string;
  readonly status: "RECRUITING" | "ELIGIBLE";
  readonly memberRole: TeamMemberRole;
  readonly joinedAt: string;
}

export interface UnverifiedCompetitionStudent {
  readonly userId: string;
  readonly fullName: string;
  readonly email: string;
  readonly studentCode: string | null;
  readonly verificationStatus: "UNVERIFIED";
  readonly universityId: string | null;
  readonly university: DeclaredUniversitySummary | null;
  readonly team: UnverifiedStudentTeamSummary;
}

export interface PaginatedMeta {
  readonly page: number;
  readonly size: number;
  readonly total: number;
  readonly totalPages: number;
}

export interface UnverifiedStudentsPageData {
  readonly data: readonly UnverifiedCompetitionStudent[];
  readonly meta: PaginatedMeta;
}

export interface StudentVerificationResult {
  readonly userId: string;
  readonly competitionId: string;
  readonly teamId: string;
  readonly decision: StudentVerificationDecision;
  readonly verificationStatus: "MANUALLY_VERIFIED" | "UNVERIFIED";
  readonly reason: string | null;
  readonly universityId: string | null;
  readonly university: DeclaredUniversitySummary | null;
  readonly studentCode: string | null;
  readonly verifiedById: string | null;
  readonly verifiedAt: string | null;
}

export type DecisionValidationResult =
  | {
      readonly ok: true;
      readonly payload: {
        readonly decision: StudentVerificationDecision;
        readonly reason?: string;
      };
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
}

export function formatTeamMemberRole(role: TeamMemberRole): string {
  return role === "LEADER" ? "Trưởng nhóm" : "Thành viên";
}

export function formatDeclaredUniversity(university: DeclaredUniversitySummary | null): string {
  if (university === null) {
    return "Chưa khai báo";
  }
  return `${university.code} — ${university.name}`;
}

export function canVerifyInCompetition(competitionStatus: string): boolean {
  return canCompetitionVerifyStudents(competitionStatus);
}

/**
 * Kiểm tra dữ liệu quyết định `VERIFY` / `REJECT` bằng `studentVerificationDecisionBodySchema`
 * trước khi gửi `API-106`. Khi từ chối (`REJECT`), bắt buộc có lý do không rỗng.
 */
export function validateStudentVerificationDecision(
  decision: StudentVerificationDecision,
  rawReason: string,
): DecisionValidationResult {
  const candidate =
    decision === "VERIFY" && rawReason.trim() === ""
      ? { decision }
      : { decision, reason: rawReason };

  const parsed = studentVerificationDecisionBodySchema.safeParse(candidate);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      ok: false,
      error:
        firstIssue?.message ??
        `Dữ liệu không hợp lệ. Lý do tối đa ${STUDENT_VERIFICATION_REASON_MAX_LENGTH} ký tự.`,
    };
  }

  return {
    ok: true,
    payload:
      parsed.data.reason !== null
        ? { decision: parsed.data.decision, reason: parsed.data.reason }
        : { decision: parsed.data.decision },
  };
}

export { STUDENT_VERIFICATION_REASON_MAX_LENGTH };
