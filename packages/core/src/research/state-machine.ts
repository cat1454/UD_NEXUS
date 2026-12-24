// Máy trạng thái và quy tắc kiểm tra thuyết minh NCKH (R01–R07, QT13–QT15).
// Hàm thuần dùng chung cho T-153, T-155, T-156, T-158.
import { ApiError } from "../api/errors";
import type { FieldIssue } from "../api/validation";

export const RESEARCH_PROJECT_STATUSES = [
  "DRAFT",
  "AWAITING_ADVISOR",
  "AWAITING_UNIT",
  "ACTIVE",
  "AWAITING_ACCEPTANCE",
  "CLOSED",
] as const;
export type ResearchProjectStatus = (typeof RESEARCH_PROJECT_STATUSES)[number];

export const RESEARCH_MEMBER_STATUSES = ["PENDING", "ACCEPTED", "DECLINED", "EXPIRED"] as const;
export type ResearchMemberStatus = (typeof RESEARCH_MEMBER_STATUSES)[number];

export const RESEARCH_DECISION_STAGES = ["ADVISOR", "UNIT"] as const;
export type ResearchDecisionStage = (typeof RESEARCH_DECISION_STAGES)[number];

export const RESEARCH_TITLE_MAX_LENGTH = 255;
export const RESEARCH_TEXT_MAX_LENGTH = 10_000;
export const RESEARCH_DECISION_REASON_MAX_LENGTH = 2_000;

export type ResearchTransitionAction =
  | "submit"
  | "advisorAccept"
  | "advisorReject"
  | "unitApprove"
  | "unitReturn"
  | "submitReport"
  | "recordAcceptance";

export interface ResearchTransitionInput {
  readonly currentStatus: ResearchProjectStatus;
  readonly action: ResearchTransitionAction;
  readonly reason?: string | null;
}

const TRANSITIONS: Record<
  ResearchTransitionAction,
  {
    readonly from: ResearchProjectStatus;
    readonly to: ResearchProjectStatus;
    readonly requiresReason: boolean;
    readonly conflictMessage: string;
    readonly conflictHint: string;
  }
> = {
  submit: {
    from: "DRAFT",
    to: "AWAITING_ADVISOR",
    requiresReason: false,
    conflictMessage: "Đề tài không còn ở trạng thái bản nháp để gửi thuyết minh.",
    conflictHint: "Tải lại đề tài. Chỉ gửi được khi đề tài còn là bản nháp.",
  },
  advisorAccept: {
    from: "AWAITING_ADVISOR",
    to: "AWAITING_UNIT",
    requiresReason: false,
    conflictMessage: "Đề tài không còn ở trạng thái chờ giảng viên hướng dẫn xác nhận.",
    conflictHint: "Tải lại danh sách đề tài để xem trạng thái mới nhất.",
  },
  advisorReject: {
    from: "AWAITING_ADVISOR",
    to: "DRAFT",
    requiresReason: true,
    conflictMessage: "Đề tài không còn ở trạng thái chờ giảng viên hướng dẫn xác nhận.",
    conflictHint: "Tải lại danh sách đề tài để xem trạng thái mới nhất.",
  },
  unitApprove: {
    from: "AWAITING_UNIT",
    to: "ACTIVE",
    requiresReason: false,
    conflictMessage: "Đề tài không còn ở trạng thái chờ đơn vị chủ trì xét duyệt.",
    conflictHint: "Tải lại danh sách đề tài để xem trạng thái mới nhất.",
  },
  unitReturn: {
    from: "AWAITING_UNIT",
    to: "DRAFT",
    requiresReason: true,
    conflictMessage: "Đề tài không còn ở trạng thái chờ đơn vị chủ trì xét duyệt.",
    conflictHint: "Tải lại danh sách đề tài để xem trạng thái mới nhất.",
  },
  submitReport: {
    from: "ACTIVE",
    to: "AWAITING_ACCEPTANCE",
    requiresReason: false,
    conflictMessage: "Đề tài không ở trạng thái đang thực hiện để nộp báo cáo tổng kết.",
    conflictHint: "Chỉ nộp báo cáo tổng kết khi đề tài ở trạng thái ACTIVE.",
  },
  recordAcceptance: {
    from: "AWAITING_ACCEPTANCE",
    to: "CLOSED",
    requiresReason: false,
    conflictMessage: "Đề tài không ở trạng thái chờ nghiệm thu.",
    conflictHint: "Chỉ ghi kết quả nghiệm thu được khi đề tài đang chờ nghiệm thu.",
  },
};

/**
 * Chuẩn hóa lý do xét duyệt/trả về bản nháp (QT14).
 * Khi trả về (`approved = false`), bắt buộc có lý do khác rỗng sau khi bỏ khoảng trắng.
 * Khi đồng ý (`approved = true`), chuỗi chỉ chứa khoảng trắng được chuẩn hóa về `null`.
 */
export function normalizeResearchDecisionReason(
  approved: boolean,
  rawReason: string | null | undefined,
): string | null {
  const trimmed = rawReason?.trim() ?? "";
  if (!approved && trimmed.length === 0) {
    throw new ApiError("VALIDATION_ERROR", {
      message: "Cần nhập lý do khi trả đề tài về bản nháp.",
      hint: "Nhập lý do phản hồi cụ thể để chủ nhiệm chỉnh sửa thuyết minh.",
      details: {
        fields: [
          {
            location: "body",
            field: "reason",
            message: "Bắt buộc nhập lý do khi trả về bản nháp.",
          },
        ],
      },
    });
  }
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Kiểm tra cạnh chuyển trạng thái theo vòng đời 1.4.9 (`07-hop-dong-phan-quyen-nckh.md`).
 * Không cho phép chuyển trạng thái ngoài 7 cạnh đã chốt.
 */
export function transitionResearchProject(input: ResearchTransitionInput): ResearchProjectStatus {
  const rule = TRANSITIONS[input.action];
  if (input.currentStatus !== rule.from) {
    throw new ApiError("CONFLICT", {
      message: rule.conflictMessage,
      hint: rule.conflictHint,
    });
  }
  if (rule.requiresReason) {
    normalizeResearchDecisionReason(false, input.reason);
  }
  return rule.to;
}

export interface ResearchSubmissionSnapshot {
  readonly title: string | null;
  readonly summary: string | null;
  readonly question: string | null;
  readonly objective: string | null;
  readonly method: string | null;
  readonly advisorId: string | null;
  readonly unitId: string | null;
}

export interface ResearchSubmissionReferences {
  readonly advisorEligible: boolean;
  /** GVHD đã hướng dẫn đủ số đề tài cho phép. */
  readonly advisorAtCapacity: boolean;
  readonly unitApproved: boolean;
}

const REQUIRED_TEXT_FIELDS = [
  { key: "title", label: "Tên đề tài", max: RESEARCH_TITLE_MAX_LENGTH },
  { key: "summary", label: "Tóm tắt đề tài", max: RESEARCH_TEXT_MAX_LENGTH },
  { key: "question", label: "Câu hỏi nghiên cứu", max: RESEARCH_TEXT_MAX_LENGTH },
  { key: "objective", label: "Mục tiêu nghiên cứu", max: RESEARCH_TEXT_MAX_LENGTH },
  { key: "method", label: "Phương pháp nghiên cứu", max: RESEARCH_TEXT_MAX_LENGTH },
] as const;

/**
 * Kiểm tra đầy đủ 7 trường thuyết minh trước khi gửi (API-139, QT14, NCKH-TC-07).
 * Trả danh sách lỗi theo từng trường để client hiển thị đồng thời toàn bộ mục còn thiếu/sai.
 */
export function validateResearchSubmission(
  project: ResearchSubmissionSnapshot,
  refs: ResearchSubmissionReferences,
): FieldIssue[] {
  const fields: FieldIssue[] = [];

  for (const spec of REQUIRED_TEXT_FIELDS) {
    const value = project[spec.key];
    if (value === null || value.trim().length === 0) {
      fields.push({
        location: "body",
        field: spec.key,
        message: `${spec.label} không được để trống.`,
      });
    } else if (value.includes("\u0000")) {
      fields.push({
        location: "body",
        field: spec.key,
        message: `${spec.label} chứa ký tự không hợp lệ.`,
      });
    } else if (value.length > spec.max) {
      fields.push({
        location: "body",
        field: spec.key,
        message: `${spec.label} tối đa ${spec.max} ký tự.`,
      });
    }
  }

  if (project.advisorId === null) {
    fields.push({
      location: "body",
      field: "advisorId",
      message: "Cần chọn giảng viên hướng dẫn trước khi gửi.",
    });
  } else if (!refs.advisorEligible) {
    fields.push({
      location: "body",
      field: "advisorId",
      message: "Giảng viên hướng dẫn không còn đủ điều kiện hoạt động.",
    });
  } else if (refs.advisorAtCapacity) {
    fields.push({
      location: "body",
      field: "advisorId",
      message: "Giảng viên này đã hướng dẫn đủ số đề tài cho phép. Chọn giảng viên khác.",
    });
  }

  if (project.unitId === null) {
    fields.push({
      location: "body",
      field: "unitId",
      message: "Cần chọn đơn vị chủ trì trước khi gửi.",
    });
  } else if (!refs.unitApproved) {
    fields.push({
      location: "body",
      field: "unitId",
      message: "Đơn vị chủ trì chưa được phê duyệt hoặc không còn hiệu lực.",
    });
  }

  return fields;
}
