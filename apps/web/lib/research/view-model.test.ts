import { describe, expect, it } from "vitest";

import type { ProposalInput, ResearchProjectDetail } from "./api-client";
import {
  availableAction,
  lastReturn,
  missingProposalFields,
  projectHistory,
  researchBadge,
} from "./view-model";

const FULL: ProposalInput = {
  title: "Tên",
  summary: "Tóm tắt",
  question: "Câu hỏi",
  objective: "Mục tiêu",
  method: "Phương pháp",
  advisorId: "a",
  unitId: "u",
};

const decision = (approved: boolean, createdAt: string) => ({
  id: createdAt,
  stage: "ADVISOR" as const,
  approved,
  reason: approved ? null : "Làm rõ sai số",
  actorName: "TS. Minh",
  createdAt,
});

describe("availableAction", () => {
  it.each([
    ["LEAD", "DRAFT", "EDIT"],
    ["LEAD", "ACTIVE", "REPORT"],
    ["ADVISOR", "AWAITING_ADVISOR", "ADVISOR"],
    ["UNIT_OFFICER", "AWAITING_UNIT", "UNIT"],
    ["UNIT_OFFICER", "AWAITING_ACCEPTANCE", "ACCEPTANCE"],
    ["MEMBER", "DRAFT", null],
    ["MEMBER", "ACTIVE", null],
    ["ADVISOR", "AWAITING_UNIT", null],
    ["UNIT_OFFICER", "AWAITING_ADVISOR", null],
    ["LEAD", "CLOSED", null],
  ] as const)("%s ở %s → %s", (role, status, expected) => {
    expect(availableAction({ status, myRoles: [role] })).toBe(expected);
  });

  it("người có hai vai trò được làm việc của vai trò đúng lượt", () => {
    expect(availableAction({ status: "AWAITING_UNIT", myRoles: ["ADVISOR", "UNIT_OFFICER"] })).toBe(
      "UNIT",
    );
  });
});

describe("missingProposalFields", () => {
  it("coi null và khoảng trắng là thiếu", () => {
    expect(missingProposalFields(FULL)).toEqual([]);
    expect(missingProposalFields({ ...FULL, question: "  ", advisorId: null })).toEqual([
      "câu hỏi nghiên cứu",
      "giảng viên hướng dẫn",
    ]);
  });
});

describe("lastReturn", () => {
  const returned = decision(false, "2026-12-01T00:00:00.000Z");

  it("chỉ có khi bản nháp vừa bị trả về", () => {
    expect(lastReturn({ status: "DRAFT", decisions: [returned] })?.reason).toBe("Làm rõ sai số");
    expect(lastReturn({ status: "AWAITING_ADVISOR", decisions: [returned] })).toBeNull();
    expect(lastReturn({ status: "DRAFT", decisions: [] })).toBeNull();
  });
});

describe("projectHistory", () => {
  it("xếp quyết định, báo cáo và nghiệm thu theo thời gian", () => {
    const project: Pick<ResearchProjectDetail, "decisions" | "report" | "acceptance"> = {
      acceptance: {
        outcome: "FAIL",
        comment: "Thiếu số liệu",
        actorName: "Khoa",
        decidedAt: "2026-12-05T00:00:00.000Z",
      },
      report: { note: null, submitterName: "Anh", submittedAt: "2026-12-04T00:00:00.000Z" },
      decisions: [
        decision(false, "2026-12-01T00:00:00.000Z"),
        decision(true, "2026-12-02T00:00:00.000Z"),
      ],
    };
    expect(projectHistory(project).map((entry) => entry.title)).toEqual([
      "Giảng viên trả về bản nháp",
      "Giảng viên xác nhận hướng dẫn",
      "Nộp báo cáo tổng kết",
      "Nghiệm thu không đạt",
    ]);
  });
});

describe("researchBadge", () => {
  it("đề tài đã đóng hiện kết luận", () => {
    expect(researchBadge("CLOSED", "PASS")).toEqual({
      status: "PASS",
      label: "Đã nghiệm thu: Đạt",
    });
    expect(researchBadge("ACTIVE", null).label).toBe("Đang thực hiện");
  });
});
