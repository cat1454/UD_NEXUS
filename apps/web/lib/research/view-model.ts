// Quy tắc hiển thị hồ sơ đề tài (SC-42 đến SC-46, T-164). Máy chủ vẫn kiểm quyền ở từng API.
import type { ResearchProjectStatus, ResearchViewerRole } from "@ud-nexus/core/research";

import type { ProposalInput, ResearchProjectDetail } from "./api-client";

export const RESEARCH_ROLE_LABELS: Readonly<Record<ResearchViewerRole, string>> = {
  LEAD: "Chủ nhiệm",
  MEMBER: "Cộng sự",
  ADVISOR: "Giảng viên hướng dẫn",
  UNIT_OFFICER: "Đơn vị chủ trì",
};

export const RESEARCH_STATUS_LABELS: Readonly<Record<ResearchProjectStatus, string>> = {
  DRAFT: "Bản nháp",
  AWAITING_ADVISOR: "Chờ giảng viên xác nhận",
  AWAITING_UNIT: "Chờ đơn vị duyệt",
  ACTIVE: "Đang thực hiện",
  AWAITING_ACCEPTANCE: "Chờ nghiệm thu",
  CLOSED: "Đã nghiệm thu",
};

/** Đề tài đã đóng hiện thẳng kết luận Đạt hoặc Không đạt thay cho "Đã nghiệm thu". */
export function researchBadge(status: ResearchProjectStatus, outcome: "PASS" | "FAIL" | null) {
  if (status !== "CLOSED" || outcome === null) {
    return { status, label: RESEARCH_STATUS_LABELS[status] };
  }
  return {
    status: outcome,
    label: `${RESEARCH_STATUS_LABELS.CLOSED}: ${outcome === "PASS" ? "Đạt" : "Không đạt"}`,
  };
}

export type ResearchAction = "EDIT" | "REPORT" | "ADVISOR" | "UNIT" | "ACCEPTANCE";

const ACTIONS: readonly (readonly [ResearchViewerRole, ResearchProjectStatus, ResearchAction])[] = [
  ["LEAD", "DRAFT", "EDIT"],
  ["LEAD", "ACTIVE", "REPORT"],
  ["ADVISOR", "AWAITING_ADVISOR", "ADVISOR"],
  ["UNIT_OFFICER", "AWAITING_UNIT", "UNIT"],
  ["UNIT_OFFICER", "AWAITING_ACCEPTANCE", "ACCEPTANCE"],
];

/** Việc người xem được làm ngay với đề tài theo ma trận phân quyền; `null` là chỉ xem. */
export function availableAction(
  project: Pick<ResearchProjectDetail, "status" | "myRoles">,
): ResearchAction | null {
  const match = ACTIONS.find(
    ([role, status]) => project.status === status && project.myRoles.includes(role),
  );
  return match?.[2] ?? null;
}

const REQUIRED_FIELDS: readonly (readonly [keyof ProposalInput, string])[] = [
  ["title", "tên đề tài"],
  ["summary", "tóm tắt"],
  ["question", "câu hỏi nghiên cứu"],
  ["objective", "mục tiêu"],
  ["method", "phương pháp"],
  ["advisorId", "giảng viên hướng dẫn"],
  ["unitId", "đơn vị chủ trì"],
];

export const PROPOSAL_FIELD_COUNT = REQUIRED_FIELDS.length;

/** Các mục còn thiếu để gửi được thuyết minh (API-139). */
export function missingProposalFields(proposal: ProposalInput): string[] {
  return REQUIRED_FIELDS.filter(([key]) => !proposal[key]?.trim()).map(([, label]) => label);
}

export function toProposal(project: ResearchProjectDetail): ProposalInput {
  return {
    title: project.title,
    summary: project.summary,
    question: project.question,
    objective: project.objective,
    method: project.method,
    advisorId: project.advisor?.userId ?? null,
    unitId: project.unit?.unitId ?? null,
  };
}

/** Quyết định trả về gần nhất, chỉ khi đề tài đang là bản nháp vì bị trả. */
export function lastReturn(project: Pick<ResearchProjectDetail, "status" | "decisions">) {
  const last = project.decisions.at(-1);
  return project.status === "DRAFT" && last !== undefined && !last.approved ? last : null;
}

export interface HistoryEntry {
  readonly key: string;
  readonly at: string;
  readonly title: string;
  readonly actorName: string;
  readonly detail: string | null;
}

/** Lịch sử xét duyệt theo thời gian, gồm cả nộp báo cáo và nghiệm thu. */
export function projectHistory(
  project: Pick<ResearchProjectDetail, "decisions" | "report" | "acceptance">,
): HistoryEntry[] {
  const { decisions, report, acceptance } = project;
  return [
    ...decisions.map((item) => ({
      key: item.id,
      at: item.createdAt,
      title:
        item.stage === "ADVISOR"
          ? item.approved
            ? "Giảng viên xác nhận hướng dẫn"
            : "Giảng viên trả về bản nháp"
          : item.approved
            ? "Đơn vị chủ trì phê duyệt thực hiện"
            : "Đơn vị chủ trì trả về bản nháp",
      actorName: item.actorName,
      detail: item.reason,
    })),
    ...(report
      ? [
          {
            key: "report",
            at: report.submittedAt,
            title: "Nộp báo cáo tổng kết",
            actorName: report.submitterName,
            detail: report.note,
          },
        ]
      : []),
    ...(acceptance
      ? [
          {
            key: "acceptance",
            at: acceptance.decidedAt,
            title: acceptance.outcome === "PASS" ? "Nghiệm thu đạt" : "Nghiệm thu không đạt",
            actorName: acceptance.actorName,
            detail: acceptance.comment,
          },
        ]
      : []),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
