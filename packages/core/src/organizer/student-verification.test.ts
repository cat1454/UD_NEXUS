import { describe, expect, it } from "vitest";

import {
  STUDENT_VERIFICATION_REASON_MAX_LENGTH,
  canCompetitionVerifyStudents,
  evaluateOrganizerStudentVerification,
  normalizeStudentVerificationReason,
  studentVerificationDecisionBodySchema,
  studentVerificationReasonSchema,
  toStudentVerificationAuditSnapshot,
  type OrganizerStudentVerificationSubject,
} from "./student-verification";

const COMPETITION_ID = "0193f000-0000-7000-8000-0000000000c1";
const UNIVERSITY_ID = "0193f000-0000-7000-8000-0000000000a1";
const VERIFIER_ID = "0193f000-0000-7000-8000-0000000000b1";
const STUDENT_ID = "0193f000-0000-7000-8000-0000000000d1";
const NOW = new Date("2026-12-16T08:30:00.000Z");

function buildStudent(
  overrides: Partial<OrganizerStudentVerificationSubject> = {},
): OrganizerStudentVerificationSubject {
  return {
    userId: STUDENT_ID,
    systemRole: "STUDENT",
    accountStatus: "ACTIVE",
    verificationStatus: "UNVERIFIED",
    universityId: UNIVERSITY_ID,
    universityIsActive: true,
    studentCode: "102240001",
    ...overrides,
  };
}

describe("studentVerificationDecisionBodySchema & studentVerificationReasonSchema (API-106)", () => {
  it("chấp nhận VERIFY không cần reason hoặc có reason đã trim", () => {
    expect(studentVerificationDecisionBodySchema.parse({ decision: "VERIFY" })).toEqual({
      decision: "VERIFY",
      reason: null,
    });

    expect(
      studentVerificationDecisionBodySchema.parse({
        decision: "VERIFY",
        reason: "  Đã đối chiếu thẻ sinh viên  ",
      }),
    ).toEqual({
      decision: "VERIFY",
      reason: "Đã đối chiếu thẻ sinh viên",
    });

    expect(
      studentVerificationDecisionBodySchema.parse({
        decision: "VERIFY",
        reason: "   ",
      }),
    ).toEqual({
      decision: "VERIFY",
      reason: null,
    });
  });

  it("bắt buộc reason không rỗng khi decision = REJECT", () => {
    expect(studentVerificationDecisionBodySchema.safeParse({ decision: "REJECT" }).success).toBe(
      false,
    );
    expect(
      studentVerificationDecisionBodySchema.safeParse({ decision: "REJECT", reason: "   " })
        .success,
    ).toBe(false);
    expect(
      studentVerificationDecisionBodySchema.safeParse({ decision: "REJECT", reason: null }).success,
    ).toBe(false);

    const parsed = studentVerificationDecisionBodySchema.parse({
      decision: "REJECT",
      reason: "  Sai mã số sinh viên  ",
    });
    expect(parsed).toEqual({
      decision: "REJECT",
      reason: "Sai mã số sinh viên",
    });
  });

  it("chặn trường lạ, reason vượt 500 ký tự và ký tự NUL (\\u0000)", () => {
    expect(
      studentVerificationDecisionBodySchema.safeParse({
        decision: "VERIFY",
        extra: "not-allowed",
      }).success,
    ).toBe(false);

    expect(
      studentVerificationDecisionBodySchema.safeParse({
        decision: "REJECT",
        reason: "x".repeat(STUDENT_VERIFICATION_REASON_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);

    const nulInReject = studentVerificationDecisionBodySchema.safeParse({
      decision: "REJECT",
      reason: "Sai MSSV\u0000khóa 2024",
    });
    expect(nulInReject.success).toBe(false);
    if (!nulInReject.success) {
      expect(nulInReject.error.issues[0]?.message).toBe("Lý do không được chứa ký tự NUL.");
    }

    expect(
      studentVerificationDecisionBodySchema.safeParse({
        decision: "VERIFY",
        reason: "\u0000",
      }).success,
    ).toBe(false);
    expect(studentVerificationReasonSchema.safeParse("ghi chú\u0000").success).toBe(false);
  });
});

describe("canCompetitionVerifyStudents (API-106)", () => {
  it.each(["PUBLISHED", "JUDGING", "RESULTS_STAGED", "RESULTS_PUBLISHED"] as const)(
    "cho phép xác minh sinh viên khi cuộc thi ở trạng thái %s",
    (status) => {
      expect(canCompetitionVerifyStudents(status)).toBe(true);
    },
  );

  it.each(["DRAFT", "ARCHIVED", "UNKNOWN"])(
    "chặn xác minh sinh viên khi cuộc thi ở trạng thái %s",
    (status) => {
      expect(canCompetitionVerifyStudents(status)).toBe(false);
    },
  );
});

describe("evaluateOrganizerStudentVerification (QT1, QT12, ADR-24)", () => {
  it("chặn thành viên BTC là sinh viên tự duyệt hoặc tự từ chối tài khoản của chính mình (SELF_VERIFICATION_FORBIDDEN)", () => {
    expect(
      evaluateOrganizerStudentVerification({
        student: buildStudent({ userId: STUDENT_ID }),
        decision: "VERIFY",
        reason: null,
        verifierId: STUDENT_ID.toUpperCase(),
        competitionId: COMPETITION_ID,
        now: NOW,
      }),
    ).toEqual({ ok: false, code: "SELF_VERIFICATION_FORBIDDEN" });

    expect(
      evaluateOrganizerStudentVerification({
        student: buildStudent({ userId: STUDENT_ID }),
        decision: "REJECT",
        reason: "Tự từ chối",
        verifierId: STUDENT_ID,
        competitionId: COMPETITION_ID,
        now: NOW,
      }),
    ).toEqual({ ok: false, code: "SELF_VERIFICATION_FORBIDDEN" });
  });

  it("VERIFY cấp MANUALLY_VERIFIED, ghi verifiedById/verifiedAt và tối thiểu hóa dữ liệu audit (QT12)", () => {
    const result = evaluateOrganizerStudentVerification({
      student: buildStudent(),
      decision: "VERIFY",
      reason: "  Khớp danh sách khoa CNTT  ",
      verifierId: VERIFIER_ID,
      competitionId: COMPETITION_ID,
      now: NOW,
    });

    expect(result).toEqual({
      ok: true,
      nextVerificationStatus: "MANUALLY_VERIFIED",
      nextVerifiedById: VERIFIER_ID,
      nextVerifiedAt: NOW,
      normalizedReason: "Khớp danh sách khoa CNTT",
      auditAction: "STUDENT_VERIFIED",
      beforeData: {
        competitionId: COMPETITION_ID,
        universityId: UNIVERSITY_ID,
        verificationStatus: "UNVERIFIED",
        verifiedById: null,
      },
      afterData: {
        competitionId: COMPETITION_ID,
        universityId: UNIVERSITY_ID,
        verificationStatus: "MANUALLY_VERIFIED",
        verifiedById: VERIFIER_ID,
      },
    });
  });

  it("REJECT giữ nguyên UNVERIFIED, không gắn verifiedById/verifiedAt và trả action STUDENT_VERIFICATION_REJECTED", () => {
    const result = evaluateOrganizerStudentVerification({
      student: buildStudent(),
      decision: "REJECT",
      reason: "MSSV không tồn tại ở trường đã chọn.",
      verifierId: VERIFIER_ID,
      competitionId: COMPETITION_ID,
      now: NOW,
    });

    expect(result).toEqual({
      ok: true,
      nextVerificationStatus: "UNVERIFIED",
      nextVerifiedById: null,
      nextVerifiedAt: null,
      normalizedReason: "MSSV không tồn tại ở trường đã chọn.",
      auditAction: "STUDENT_VERIFICATION_REJECTED",
      beforeData: {
        competitionId: COMPETITION_ID,
        universityId: UNIVERSITY_ID,
        verificationStatus: "UNVERIFIED",
        verifiedById: null,
      },
      afterData: {
        competitionId: COMPETITION_ID,
        universityId: UNIVERSITY_ID,
        verificationStatus: "UNVERIFIED",
        verifiedById: null,
      },
    });
  });

  it.each(["DOMAIN_VERIFIED", "MANUALLY_VERIFIED"] as const)(
    "từ chối thao tác khi tài khoản đã ở trạng thái %s",
    (verificationStatus) => {
      const result = evaluateOrganizerStudentVerification({
        student: buildStudent({ verificationStatus }),
        decision: "VERIFY",
        reason: null,
        verifierId: VERIFIER_ID,
        competitionId: COMPETITION_ID,
        now: NOW,
      });

      expect(result).toEqual({ ok: false, code: "ALREADY_VERIFIED" });
    },
  );

  it.each(["STAFF", "ADMIN"] as const)(
    "từ chối xác minh sinh viên đối với tài khoản vai trò %s",
    (systemRole) => {
      const result = evaluateOrganizerStudentVerification({
        student: buildStudent({ systemRole }),
        decision: "VERIFY",
        reason: null,
        verifierId: VERIFIER_ID,
        competitionId: COMPETITION_ID,
        now: NOW,
      });

      expect(result).toEqual({ ok: false, code: "NOT_STUDENT_ACCOUNT" });
    },
  );

  it("chặn VERIFY nếu tài khoản sinh viên đang SUSPENDED hoặc trường thành viên đã tắt (isActive = false)", () => {
    expect(
      evaluateOrganizerStudentVerification({
        student: buildStudent({ accountStatus: "SUSPENDED" }),
        decision: "VERIFY",
        reason: null,
        verifierId: VERIFIER_ID,
        competitionId: COMPETITION_ID,
        now: NOW,
      }),
    ).toEqual({ ok: false, code: "STUDENT_ACCOUNT_SUSPENDED" });

    expect(
      evaluateOrganizerStudentVerification({
        student: buildStudent({ universityIsActive: false }),
        decision: "VERIFY",
        reason: null,
        verifierId: VERIFIER_ID,
        competitionId: COMPETITION_ID,
        now: NOW,
      }),
    ).toEqual({ ok: false, code: "UNIVERSITY_INACTIVE" });

    // REJECT vẫn cho phép khi trường đã bị vô hiệu hóa để BTC yêu cầu sinh viên chọn lại trường hợp lệ.
    expect(
      evaluateOrganizerStudentVerification({
        student: buildStudent({ universityIsActive: false }),
        decision: "REJECT",
        reason: "Trường khai báo đã ngừng hoạt động, vui lòng cập nhật lại.",
        verifierId: VERIFIER_ID,
        competitionId: COMPETITION_ID,
        now: NOW,
      }).ok,
    ).toBe(true);
  });

  it("chặn VERIFY nếu sinh viên chưa khai báo đủ universityId hoặc studentCode", () => {
    expect(
      evaluateOrganizerStudentVerification({
        student: buildStudent({ universityId: null, universityIsActive: null }),
        decision: "VERIFY",
        reason: null,
        verifierId: VERIFIER_ID,
        competitionId: COMPETITION_ID,
        now: NOW,
      }),
    ).toEqual({ ok: false, code: "MISSING_DECLARED_STUDENT_IDENTITY" });

    expect(
      evaluateOrganizerStudentVerification({
        student: buildStudent({ studentCode: "   " }),
        decision: "VERIFY",
        reason: null,
        verifierId: VERIFIER_ID,
        competitionId: COMPETITION_ID,
        now: NOW,
      }),
    ).toEqual({ ok: false, code: "MISSING_DECLARED_STUDENT_IDENTITY" });
  });

  it("chặn REJECT nếu thiếu reason và chuẩn hóa bản chụp audit không chứa PII dư thừa", () => {
    expect(normalizeStudentVerificationReason(undefined)).toBeNull();
    expect(
      evaluateOrganizerStudentVerification({
        student: buildStudent(),
        decision: "REJECT",
        reason: "  ",
        verifierId: VERIFIER_ID,
        competitionId: COMPETITION_ID,
        now: NOW,
      }),
    ).toEqual({ ok: false, code: "REASON_REQUIRED_FOR_REJECT" });

    const snapshot = toStudentVerificationAuditSnapshot({
      competitionId: COMPETITION_ID,
      universityId: UNIVERSITY_ID,
      verificationStatus: "MANUALLY_VERIFIED",
      verifiedById: VERIFIER_ID,
    });
    expect(Object.keys(snapshot).sort()).toEqual([
      "competitionId",
      "universityId",
      "verificationStatus",
      "verifiedById",
    ]);
  });
});
