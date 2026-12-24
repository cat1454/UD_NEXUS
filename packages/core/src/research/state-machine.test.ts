import { describe, expect, it } from "vitest";

import { ApiError } from "../api/errors";

import {
  RESEARCH_PROJECT_STATUSES,
  RESEARCH_TEXT_MAX_LENGTH,
  RESEARCH_TITLE_MAX_LENGTH,
  normalizeResearchDecisionReason,
  transitionResearchProject,
  validateResearchSubmission,
  type ResearchProjectStatus,
  type ResearchTransitionAction,
} from "./state-machine";

describe("transitionResearchProject (vòng đời 1.4.9)", () => {
  it.each([
    ["DRAFT", "submit", undefined, "AWAITING_ADVISOR"],
    ["AWAITING_ADVISOR", "advisorAccept", undefined, "AWAITING_UNIT"],
    ["AWAITING_ADVISOR", "advisorReject", "Bổ sung phương pháp", "DRAFT"],
    ["AWAITING_UNIT", "unitApprove", undefined, "ACTIVE"],
    ["AWAITING_UNIT", "unitReturn", "Làm rõ mục tiêu", "DRAFT"],
    ["ACTIVE", "submitReport", undefined, "AWAITING_ACCEPTANCE"],
    ["AWAITING_ACCEPTANCE", "recordAcceptance", undefined, "CLOSED"],
  ] as const)("cho phép cạnh hợp lệ %s --(%s)--> %s", (currentStatus, action, reason, expected) => {
    expect(transitionResearchProject({ currentStatus, action, reason })).toBe(expected);
  });

  const validSourceByAction: Record<ResearchTransitionAction, ResearchProjectStatus> = {
    submit: "DRAFT",
    advisorAccept: "AWAITING_ADVISOR",
    advisorReject: "AWAITING_ADVISOR",
    unitApprove: "AWAITING_UNIT",
    unitReturn: "AWAITING_UNIT",
    submitReport: "ACTIVE",
    recordAcceptance: "AWAITING_ACCEPTANCE",
  };

  for (const [action, validSource] of Object.entries(validSourceByAction) as [
    ResearchTransitionAction,
    ResearchProjectStatus,
  ][]) {
    const invalidStatuses = RESEARCH_PROJECT_STATUSES.filter((s) => s !== validSource);
    it.each(invalidStatuses)("chặn %s từ trạng thái %s bằng 409 CONFLICT", (status) => {
      try {
        transitionResearchProject({
          currentStatus: status,
          action,
          reason: "Lý do hợp lệ",
        });
        expect.unreachable("Phải ném CONFLICT");
      } catch (error) {
        expect(error).toBeInstanceOf(ApiError);
        expect((error as ApiError).errorCode).toBe("CONFLICT");
        expect((error as ApiError).statusCode).toBe(409);
      }
    });
  }

  it.each(["advisorReject", "unitReturn"] as const)("bắt buộc lý do khác rỗng cho %s", (action) => {
    const currentStatus = action === "advisorReject" ? "AWAITING_ADVISOR" : "AWAITING_UNIT";
    for (const reason of [undefined, null, "", "   \t\n "]) {
      try {
        transitionResearchProject({ currentStatus, action, reason });
        expect.unreachable("Phải ném VALIDATION_ERROR");
      } catch (error) {
        expect(error).toBeInstanceOf(ApiError);
        expect((error as ApiError).errorCode).toBe("VALIDATION_ERROR");
        expect((error as ApiError).details).toMatchObject({
          fields: [{ location: "body", field: "reason" }],
        });
      }
    }
  });
});

describe("normalizeResearchDecisionReason", () => {
  it("chuẩn hóa lý do trống thành null khi đồng ý và cắt khoảng trắng khi có ghi chú", () => {
    expect(normalizeResearchDecisionReason(true, undefined)).toBeNull();
    expect(normalizeResearchDecisionReason(true, null)).toBeNull();
    expect(normalizeResearchDecisionReason(true, "   ")).toBeNull();
    expect(normalizeResearchDecisionReason(true, "  Đồng ý hướng dẫn  ")).toBe("Đồng ý hướng dẫn");
  });

  it("giữ lý do đã cắt khoảng trắng khi trả về bản nháp", () => {
    expect(normalizeResearchDecisionReason(false, "  Cần sửa câu hỏi  ")).toBe("Cần sửa câu hỏi");
  });
});

describe("validateResearchSubmission (API-139, QT14)", () => {
  const validProject = {
    title: "Nghiên cứu lọc nước",
    summary: "Tóm tắt",
    question: "Câu hỏi nghiên cứu",
    objective: "Mục tiêu nghiên cứu",
    method: "Phương pháp thực nghiệm",
    advisorId: "01940000-0000-7000-8000-000000000001",
    unitId: "01940000-0000-7000-8000-000000000002",
  };
  const validRefs = { advisorEligible: true, advisorAtCapacity: false, unitApproved: true };

  it("trả mảng rỗng khi đủ 7 trường và tham chiếu hợp lệ", () => {
    expect(validateResearchSubmission(validProject, validRefs)).toEqual([]);
  });

  it("NCKH-TC-07: báo đồng thời question trắng, advisorId thiếu và unitId chưa duyệt", () => {
    const issues = validateResearchSubmission(
      { ...validProject, question: "   \n\t ", advisorId: null },
      { advisorEligible: false, advisorAtCapacity: false, unitApproved: false },
    );
    expect(issues.map((item) => item.field)).toEqual(["question", "advisorId", "unitId"]);
    for (const issue of issues) {
      expect(issue.location).toBe("body");
      expect(issue.message).toMatch(/\S/);
    }
  });

  it("báo lỗi khi GVHD không còn đủ điều kiện dù đã lưu advisorId", () => {
    const issues = validateResearchSubmission(validProject, {
      ...validRefs,
      advisorEligible: false,
    });
    expect(issues.map((item) => item.field)).toEqual(["advisorId"]);
  });

  it("báo lỗi khi GVHD đã hướng dẫn đủ số đề tài", () => {
    const issues = validateResearchSubmission(validProject, {
      ...validRefs,
      advisorAtCapacity: true,
    });
    expect(issues.map((item) => item.field)).toEqual(["advisorId"]);
    expect(issues[0]?.message).toContain("đủ số đề tài");
  });

  it("chặn ký tự NUL và chuỗi vượt giới hạn độ dài trong dữ liệu đã lưu", () => {
    const issues = validateResearchSubmission(
      {
        ...validProject,
        title: "a".repeat(RESEARCH_TITLE_MAX_LENGTH + 1),
        summary: "x\u0000y",
        method: "b".repeat(RESEARCH_TEXT_MAX_LENGTH + 1),
      },
      validRefs,
    );
    expect(issues.map((item) => item.field)).toEqual(["title", "summary", "method"]);
  });
});
