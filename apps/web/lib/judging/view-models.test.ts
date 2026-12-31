import { describe, expect, it } from "vitest";

import {
  ClientApiError,
  type CompetitionJudgeItem,
  type RoundJudgeAssignmentRow,
} from "./api-client";
import {
  canReplaceAssignment,
  canUnlockScore,
  countAvailableJudges,
  describeCoiDeclaration,
  describeFacultyReviewStatus,
  describeJudgeInvitationStatus,
  describeJudgingMutationError,
  getRoundNotAssignableReason,
  groupAssignmentsBySubmission,
  isAssignmentOverdue,
  isRoundAssignable,
  isRoundCoverageComplete,
  isSubmissionUnderAssigned,
  parseAndValidateJudgeEmails,
  postAcceptDestination,
  summarizeFacultyReviews,
} from "./view-models";

function makeJudge(overrides: Partial<CompetitionJudgeItem> = {}): CompetitionJudgeItem {
  return {
    invitationId: "01950000-0000-7000-8000-000000000001",
    judgeId: "01950000-0000-7000-8000-000000000101",
    name: "TS. Nguyễn Văn A",
    invitationStatus: "ACCEPTED",
    coiDeclared: true,
    conflictTeamIds: [],
    conflictFaculties: [],
    facultyReviews: [],
    assignmentCount: 0,
    openAssignmentCount: 0,
    ...overrides,
  };
}

function makeAssignment(overrides: Partial<RoundJudgeAssignmentRow> = {}): RoundJudgeAssignmentRow {
  return {
    assignmentId: "01950000-0000-7000-8000-000000000201",
    submissionId: "01950000-0000-7000-8000-000000000301",
    teamId: "team1",
    teamName: "Đội Sao Mai",
    judgeId: "01950000-0000-7000-8000-000000000101",
    judgeName: "TS. Nguyễn Văn A",
    status: "ASSIGNED",
    dueAt: "2026-12-20T12:00:00.000Z",
    scoreId: null,
    scoreStatus: null,
    ...overrides,
  };
}

describe("parseAndValidateJudgeEmails", () => {
  it("chuẩn hóa email nội bộ và email Google cá nhân, loại bỏ trùng lặp", () => {
    const result = parseAndValidateJudgeEmails(
      "  GV1@DUT.UDN.VN, chuyengia@gmail.com;\ngv1@dut.udn.vn  other@outlook.com",
    );
    expect(result.error).toBeNull();
    expect(result.emails).toEqual(["gv1@dut.udn.vn", "chuyengia@gmail.com", "other@outlook.com"]);
    expect(result.invalidEmails).toEqual([]);
    expect(result.duplicateCount).toBe(1);
  });

  it("báo lỗi khi rỗng, sai định dạng hoặc vượt quá 50 email", () => {
    expect(parseAndValidateJudgeEmails("   \n , ").error).toContain("ít nhất 1");
    const invalid = parseAndValidateJudgeEmails("ok@dut.udn.vn, khong-hop-le");
    expect(invalid.error).toContain("không hợp lệ");
    expect(invalid.invalidEmails).toEqual(["khong-hop-le"]);

    const fiftyOne = Array.from({ length: 51 }, (_, index) => `j${index}@gmail.com`).join(", ");
    expect(parseAndValidateJudgeEmails(fiftyOne).error).toContain("50");
  });
});

describe("groupAssignmentsBySubmission & coverage", () => {
  it("cảnh báo khi một trong hai người đã phân công không còn hợp lệ", () => {
    const team = {
      teamId: "team1",
      submissionId: "s1",
      name: "Đội",
      submissionStatus: "SUBMITTED",
      judging: { memberIds: ["m"], eligibility: { j1: "ELIGIBLE", j2: "FACULTY_REVIEW_PENDING" } },
    };
    const groups = groupAssignmentsBySubmission(
      ["j1", "j2"].map((judgeId) => makeAssignment({ judgeId, submissionId: "s1" })),
      [team],
    );
    expect(groups[0]!.activeByJudgeId.size).toBe(2);
    expect(groups[0]!.activeJudgeCount).toBe(1);
    expect(isSubmissionUnderAssigned(groups[0]!, true)).toBe(true);
  });
  it("không tính assignment REPLACED vào số giám khảo đang phụ trách", () => {
    const groups = groupAssignmentsBySubmission([
      makeAssignment({ assignmentId: "a1", judgeId: "j1", status: "REPLACED" }),
      makeAssignment({ assignmentId: "a2", judgeId: "j2", status: "ASSIGNED" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.activeJudgeCount).toBe(1);
    expect(groups[0]!.replacedRows).toHaveLength(1);
    expect(isSubmissionUnderAssigned(groups[0]!, true)).toBe(true);
    expect(isSubmissionUnderAssigned(groups[0]!, false)).toBe(false);
  });

  it("chỉ coi dữ liệu đủ cả vòng khi không lọc status và totalPages <= 1", () => {
    expect(isRoundCoverageComplete({ page: 1, size: 50, total: 5, totalPages: 1 }, "")).toBe(true);
    expect(isRoundCoverageComplete({ page: 1, size: 20, total: 25, totalPages: 2 }, "")).toBe(
      false,
    );
    expect(
      isRoundCoverageComplete({ page: 1, size: 50, total: 5, totalPages: 1 }, "ASSIGNED"),
    ).toBe(false);
  });
});

describe("overdue, replace, unlock and round assignability", () => {
  const serverNowMs = Date.parse("2026-12-19T12:00:00.000Z");

  it("thay được giám khảo chưa khóa điểm, kể cả khi còn hạn", () => {
    expect(canReplaceAssignment({ status: "ASSIGNED" })).toBe(true);
    expect(canReplaceAssignment({ status: "IN_PROGRESS" })).toBe(true);
    expect(canReplaceAssignment({ status: "LOCKED" })).toBe(false);
    expect(canReplaceAssignment({ status: "REPLACED" })).toBe(false);
  });

  it("bài đã khóa điểm không tính là quá hạn", () => {
    expect(
      isAssignmentOverdue({ status: "LOCKED", dueAt: "2026-12-18T00:00:00.000Z" }, serverNowMs),
    ).toBe(false);
    expect(
      isAssignmentOverdue({ status: "ASSIGNED", dueAt: "2026-12-18T00:00:00.000Z" }, serverNowMs),
    ).toBe(true);
  });

  it("chỉ cho mở khóa bảng điểm khi cả assignment và score đều LOCKED", () => {
    expect(canUnlockScore({ status: "LOCKED", scoreId: "s1", scoreStatus: "LOCKED" })).toBe(true);
    expect(canUnlockScore({ status: "LOCKED", scoreId: null, scoreStatus: "LOCKED" })).toBe(false);
    expect(canUnlockScore({ status: "IN_PROGRESS", scoreId: "s1", scoreStatus: "UNLOCKED" })).toBe(
      false,
    );
    expect(canUnlockScore({ status: "REPLACED", scoreId: "s1", scoreStatus: "LOCKED" })).toBe(
      false,
    );
  });

  it("kiểm tra vòng thi có thể phân công", () => {
    expect(isRoundAssignable({ status: "CLOSED", judgingDeadlineAt: null }, serverNowMs)).toBe(
      true,
    );
    expect(
      isRoundAssignable(
        { status: "JUDGING", judgingDeadlineAt: "2026-12-20T00:00:00.000Z" },
        serverNowMs,
      ),
    ).toBe(true);
    expect(isRoundAssignable({ status: "OPEN", judgingDeadlineAt: null }, serverNowMs)).toBe(false);
    expect(
      getRoundNotAssignableReason(
        { status: "JUDGING", judgingDeadlineAt: "2026-12-19T11:00:00.000Z" },
        serverNowMs,
      ),
    ).toContain("quá hạn");
  });
});

describe("COI, statuses and error mappings", () => {
  it("phân biệt chưa nhận lời mời, chưa khai báo COI, đã khai báo sạch và có lưu ý", () => {
    expect(
      describeCoiDeclaration(makeJudge({ invitationStatus: "PENDING", coiDeclared: false })).label,
    ).toBe("Chưa nhận lời mời");
    expect(describeCoiDeclaration(makeJudge({ coiDeclared: false })).label).toBe("Chưa khai báo");
    expect(describeCoiDeclaration(makeJudge({ coiDeclared: true })).label).toBe(
      "Đã khai báo — không xung đột",
    );
    expect(describeCoiDeclaration(makeJudge({ conflictFaculties: ["CNTT"] })).detail).toContain(
      "1 khoa",
    );
  });

  it("tổng hợp và mô tả trạng thái lời mời, rà soát khoa và điểm đến sau nhận lời", () => {
    expect(describeJudgeInvitationStatus("EXPIRED").label).toBe("Đã hết hạn");
    expect(describeJudgeInvitationStatus("REVOKED").label).toBe("Đã thu hồi");
    expect(describeFacultyReviewStatus("PENDING_REVIEW").label).toBe("Chờ rà soát");
    expect(describeFacultyReviewStatus("CLEARED").label).toBe("Không trùng khoa");
    expect(describeFacultyReviewStatus("CONFLICT").label).toBe("Có xung đột");

    const counts = summarizeFacultyReviews(
      makeJudge({
        facultyReviews: [
          {
            teamId: "t1",
            status: "PENDING_REVIEW",
            reviewedAt: null,
            reviewedById: null,
            reason: null,
            evidence: null,
            reviewedMemberCount: null,
          },
          {
            teamId: "t2",
            status: "CLEARED",
            reviewedAt: "2026-12-19T00:00:00.000Z",
            reviewedById: "u1",
            reason: "Khác khoa",
            evidence: "Danh sách",
            reviewedMemberCount: 3,
          },
          {
            teamId: "t3",
            status: "CONFLICT",
            reviewedAt: "2026-12-19T00:00:00.000Z",
            reviewedById: "u1",
            reason: "Cùng khoa",
            evidence: "Danh sách",
            reviewedMemberCount: 2,
          },
        ],
      }),
    );
    expect(counts).toEqual({ pending: 1, cleared: 1, conflict: 1 });

    expect(postAcceptDestination("JUDGE").href).toBe("/judge/conflicts");
    expect(postAcceptDestination("ORGANIZER_MEMBER").href).toBe("/organizer");
    expect(postAcceptDestination("MENTOR").href).toBe("/mentor/slots");
  });

  it("ánh xạ đầy đủ lỗi nghiệp vụ sang thông điệp tiếng Việt có hướng dẫn", () => {
    const coi = describeJudgingMutationError(
      new ClientApiError({
        statusCode: 409,
        errorCode: "COI_CONFLICT",
        message: "Có xung đột.",
        hint: "Đổi giám khảo.",
      }),
      "assign",
    );
    expect(coi.title).toContain("xung đột lợi ích");

    const pending = describeJudgingMutationError(
      new ClientApiError({
        statusCode: 409,
        errorCode: "CONFLICT",
        message: "Đang chờ.",
        hint: "Rà soát.",
        details: { reason: "FACULTY_REVIEW_PENDING" },
      }),
      "assign",
    );
    expect(pending.title).toContain("rà soát theo khoa");

    const minJudges = describeJudgingMutationError(
      new ClientApiError({
        statusCode: 409,
        errorCode: "MIN_JUDGES_REQUIRED",
        message: "Thiếu.",
        hint: "Thêm.",
      }),
      "assign",
    );
    expect(minJudges.message).toContain("2 giám khảo");

    const published = describeJudgingMutationError(
      new ClientApiError({
        statusCode: 409,
        errorCode: "RESULTS_ALREADY_PUBLISHED",
        message: "Đã công bố.",
        hint: "Kiểm tra.",
      }),
      "unlock",
    );
    expect(published.title).toContain("đã công bố");

    const invalid = describeJudgingMutationError(
      new ClientApiError({
        statusCode: 404,
        errorCode: "INVITATION_INVALID",
        message: "Invalid.",
        hint: "Ask new.",
      }),
      "accept",
    );
    expect(invalid.title).toContain("không còn hiệu lực");
  });
});

describe("countAvailableJudges (T-558)", () => {
  it("cộng người đang chấm với người còn nhận được bài, không đếm trùng", () => {
    const eligibility = { a: "ELIGIBLE", b: "COI_CONFLICT", c: "ELIGIBLE" };
    expect(countAvailableJudges(eligibility, new Set(["a", "d"]))).toBe(3);
    expect(countAvailableJudges({}, new Set())).toBe(0);
  });
});
