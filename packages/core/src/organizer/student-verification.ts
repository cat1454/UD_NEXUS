// Quy tắc thuần cho BTC xác minh sinh viên dùng email cá nhân trong phạm vi cuộc thi
// (B12, API-105, API-106, QT1, QT2, QT12).
import { z } from "zod";

import { STUDENT_SYSTEM_ROLE } from "../auth/authorization";

export const STUDENT_VERIFICATION_DECISIONS = ["VERIFY", "REJECT"] as const;
export type StudentVerificationDecision = (typeof STUDENT_VERIFICATION_DECISIONS)[number];

export const STUDENT_VERIFICATION_AUDIT_ACTIONS = [
  "STUDENT_VERIFIED",
  "STUDENT_VERIFICATION_REJECTED",
] as const;
export type StudentVerificationAuditAction = (typeof STUDENT_VERIFICATION_AUDIT_ACTIONS)[number];

export const STUDENT_VERIFICATION_REASON_MAX_LENGTH = 500;

/**
 * Các trạng thái cuộc thi đang hoạt động cho phép BTC xác minh sinh viên (API-106).
 * Chặn `DRAFT` (chưa công bố) và `ARCHIVED` (cuộc thi cũ đã lưu trữ) vì `MANUALLY_VERIFIED`
 * có hiệu lực trên toàn nền tảng.
 */
export const VERIFIABLE_COMPETITION_STATUSES = [
  "PUBLISHED",
  "JUDGING",
  "RESULTS_STAGED",
  "RESULTS_PUBLISHED",
] as const;
export type VerifiableCompetitionStatus = (typeof VERIFIABLE_COMPETITION_STATUSES)[number];

export function canCompetitionVerifyStudents(competitionStatus: string): boolean {
  return (VERIFIABLE_COMPETITION_STATUSES as readonly string[]).includes(competitionStatus);
}

/**
 * Chuẩn hóa lý do xác minh / từ chối của BTC: cắt khoảng trắng hai đầu,
 * gom `undefined`, `null` hoặc chuỗi rỗng về `null`.
 */
export function normalizeStudentVerificationReason(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * Lược đồ Zod cho trường `reason` tùy chọn (tối đa 500 ký tự sau chuẩn hóa).
 * Chặn ký tự NUL (`\u0000`) vì PostgreSQL `TEXT` từ chối byte NUL (lỗi `22021`) khi ghi `audit_logs.reason`.
 */
export const studentVerificationReasonSchema = z
  .union([
    z
      .string()
      .refine((value) => !value.includes("\u0000"), "Lý do không được chứa ký tự NUL.")
      .trim()
      .max(
        STUDENT_VERIFICATION_REASON_MAX_LENGTH,
        `Lý do tối đa ${STUDENT_VERIFICATION_REASON_MAX_LENGTH} ký tự.`,
      ),
    z.null(),
  ])
  .transform((value) => normalizeStudentVerificationReason(value));

/**
 * Lược đồ thân request của `API-106 PATCH .../students/{userId}/verification`:
 * - `decision`: `VERIFY` hoặc `REJECT`.
 * - `reason`: tùy chọn khi `VERIFY`, bắt buộc (không rỗng) khi `REJECT`.
 */
export const studentVerificationDecisionBodySchema = z
  .object({
    decision: z.enum(STUDENT_VERIFICATION_DECISIONS).meta({
      description:
        "Quyết định của BTC: `VERIFY` (cấp `MANUALLY_VERIFIED`) hoặc `REJECT` (giữ `UNVERIFIED` kèm lý do).",
      example: "VERIFY",
    }),
    reason: studentVerificationReasonSchema.optional().meta({
      description:
        "Ghi chú đối chiếu hoặc lý do từ chối (bắt buộc khi `decision = REJECT`, tối đa 500 ký tự, không chứa ký tự NUL).",
      example: "MSSV không khớp danh sách sinh viên khóa 2024 của trường đã khai báo.",
    }),
  })
  .strict()
  .transform((value) => ({
    decision: value.decision,
    reason: normalizeStudentVerificationReason(value.reason),
  }))
  .superRefine((value, ctx) => {
    if (value.decision === "REJECT" && value.reason === null) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "Bắt buộc nhập lý do khi từ chối xác minh sinh viên.",
      });
    }
  });

export type StudentVerificationDecisionBody = z.output<
  typeof studentVerificationDecisionBodySchema
>;

/**
 * Bản chụp tối thiểu hóa dữ liệu cá nhân cho `audit_logs` (QT12, Q5):
 * chỉ giữ ID và trạng thái xác minh cần thiết, không lưu họ tên, email hay MSSV dư thừa.
 */
export interface StudentVerificationAuditSnapshot {
  readonly competitionId: string;
  readonly universityId: string | null;
  readonly verificationStatus: "UNVERIFIED" | "MANUALLY_VERIFIED";
  readonly verifiedById: string | null;
}

export function toStudentVerificationAuditSnapshot(
  record: StudentVerificationAuditSnapshot,
): StudentVerificationAuditSnapshot {
  return {
    competitionId: record.competitionId,
    universityId: record.universityId,
    verificationStatus: record.verificationStatus,
    verifiedById: record.verifiedById,
  };
}

export interface OrganizerStudentVerificationSubject {
  readonly userId: string;
  readonly systemRole: string;
  readonly accountStatus: string;
  readonly verificationStatus: string;
  readonly universityId: string | null;
  readonly universityIsActive: boolean | null;
  readonly studentCode: string | null;
}

export interface EvaluateStudentVerificationInput {
  readonly student: OrganizerStudentVerificationSubject;
  readonly decision: StudentVerificationDecision;
  readonly reason: string | null | undefined;
  readonly verifierId: string;
  readonly competitionId: string;
  readonly now: Date;
}

export type StudentVerificationRejectCode =
  | "SELF_VERIFICATION_FORBIDDEN"
  | "NOT_STUDENT_ACCOUNT"
  | "ALREADY_VERIFIED"
  | "STUDENT_ACCOUNT_SUSPENDED"
  | "MISSING_DECLARED_STUDENT_IDENTITY"
  | "UNIVERSITY_INACTIVE"
  | "REASON_REQUIRED_FOR_REJECT";

export type StudentVerificationEvaluation =
  | {
      readonly ok: true;
      readonly nextVerificationStatus: "MANUALLY_VERIFIED" | "UNVERIFIED";
      readonly nextVerifiedById: string | null;
      readonly nextVerifiedAt: Date | null;
      readonly normalizedReason: string | null;
      readonly auditAction: StudentVerificationAuditAction;
      readonly beforeData: StudentVerificationAuditSnapshot;
      readonly afterData: StudentVerificationAuditSnapshot;
    }
  | {
      readonly ok: false;
      readonly code: StudentVerificationRejectCode;
    };

/**
 * Đánh giá nghiệp vụ thuần cho quyết định xác minh sinh viên dùng email cá nhân của BTC (API-106, QT1, QT12):
 * - Chặn thành viên BTC là sinh viên tự xác minh tài khoản của chính mình (`SELF_VERIFICATION_FORBIDDEN`, ADR-24).
 * - Chỉ áp dụng cho tài khoản `system_role = STUDENT` đang ở trạng thái `UNVERIFIED`.
 * - `VERIFY`: yêu cầu tài khoản không bị `SUSPENDED`, đã khai báo đủ `universityId` (trường còn `isActive = true`)
 *   và `studentCode`; chuyển sang `MANUALLY_VERIFIED`, ghi nhận `verifiedById` và `verifiedAt`, tuyệt đối không đổi `systemRole`.
 * - `REJECT`: bắt buộc có `reason`; giữ nguyên `UNVERIFIED` cùng `universityId` + `studentCode` đã khai báo để
 *   sinh viên đối chiếu và cập nhật lại qua `API-08`.
 */
export function evaluateOrganizerStudentVerification(
  input: EvaluateStudentVerificationInput,
): StudentVerificationEvaluation {
  const { student, decision, verifierId, competitionId, now } = input;
  if (verifierId.trim().toLowerCase() === student.userId.trim().toLowerCase()) {
    return { ok: false, code: "SELF_VERIFICATION_FORBIDDEN" };
  }

  if (student.systemRole !== STUDENT_SYSTEM_ROLE) {
    return { ok: false, code: "NOT_STUDENT_ACCOUNT" };
  }

  if (student.verificationStatus !== "UNVERIFIED") {
    return { ok: false, code: "ALREADY_VERIFIED" };
  }

  if (decision === "VERIFY" && student.accountStatus === "SUSPENDED") {
    return { ok: false, code: "STUDENT_ACCOUNT_SUSPENDED" };
  }

  const normalizedReason = normalizeStudentVerificationReason(input.reason);
  if (decision === "REJECT" && normalizedReason === null) {
    return { ok: false, code: "REASON_REQUIRED_FOR_REJECT" };
  }

  const hasUniversity = student.universityId !== null && student.universityId.trim() !== "";
  const hasStudentCode = student.studentCode !== null && student.studentCode.trim() !== "";
  if (decision === "VERIFY" && (!hasUniversity || !hasStudentCode)) {
    return { ok: false, code: "MISSING_DECLARED_STUDENT_IDENTITY" };
  }

  if (decision === "VERIFY" && student.universityIsActive !== true) {
    return { ok: false, code: "UNIVERSITY_INACTIVE" };
  }

  const beforeData = toStudentVerificationAuditSnapshot({
    competitionId,
    universityId: student.universityId,
    verificationStatus: "UNVERIFIED",
    verifiedById: null,
  });

  if (decision === "VERIFY") {
    const afterData = toStudentVerificationAuditSnapshot({
      competitionId,
      universityId: student.universityId,
      verificationStatus: "MANUALLY_VERIFIED",
      verifiedById: verifierId,
    });
    return {
      ok: true,
      nextVerificationStatus: "MANUALLY_VERIFIED",
      nextVerifiedById: verifierId,
      nextVerifiedAt: now,
      normalizedReason,
      auditAction: "STUDENT_VERIFIED",
      beforeData,
      afterData,
    };
  }

  const afterData = toStudentVerificationAuditSnapshot({
    competitionId,
    universityId: student.universityId,
    verificationStatus: "UNVERIFIED",
    verifiedById: null,
  });
  return {
    ok: true,
    nextVerificationStatus: "UNVERIFIED",
    nextVerifiedById: null,
    nextVerifiedAt: null,
    normalizedReason,
    auditAction: "STUDENT_VERIFICATION_REJECTED",
    beforeData,
    afterData,
  };
}
