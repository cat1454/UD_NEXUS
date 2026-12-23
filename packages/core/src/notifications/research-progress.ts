// Thông báo tiến độ hồ sơ NCKH qua Outbox (R03–R07, QT14). Nhóm chốt ngày 23/12/2026: người phải xử lý
// bước kế tiếp và người chờ kết quả đều được báo.
import { buildNotifyEvent, NOTIFY_MAX_RECIPIENTS, type NotifyOutboxEvent } from "./event";

/** `TO_*` báo người phải xử lý bước kế tiếp; các loại còn lại báo kết quả cho người đang chờ. */
export type ResearchProgressKind =
  | "TO_ADVISOR"
  | "ADVISOR_ACCEPTED"
  | "ADVISOR_RETURNED"
  | "TO_UNIT"
  | "UNIT_APPROVED"
  | "UNIT_RETURNED"
  | "TO_ACCEPTANCE"
  | "ACCEPTANCE_RECORDED";

export interface ResearchProgressInput {
  readonly kind: ResearchProgressKind;
  readonly projectId: string;
  readonly projectTitle: string | null;
  /** Phân biệt từng lần chuyển bước (mã quyết định, báo cáo...) để hồ sơ gửi lại vẫn được báo. */
  readonly transitionKey: string;
  readonly recipientIds: readonly string[];
}

// Lý do trả hồ sơ và nhận xét nghiệm thu chỉ đọc trong hồ sơ, không đưa vào thư.
const COPY: Readonly<
  Record<ResearchProgressKind, { readonly title: string; readonly next: string }>
> = {
  TO_ADVISOR: {
    title: "Có thuyết minh đề tài chờ bạn xác nhận hướng dẫn",
    next: "Mở hồ sơ để đồng ý hoặc trả lại chủ nhiệm.",
  },
  ADVISOR_ACCEPTED: {
    title: "Giảng viên đã đồng ý hướng dẫn đề tài",
    next: "Hồ sơ đang chờ đơn vị chủ trì duyệt.",
  },
  ADVISOR_RETURNED: {
    title: "Giảng viên đã trả lại thuyết minh đề tài",
    next: "Mở hồ sơ để xem lý do, chỉnh sửa rồi gửi lại.",
  },
  TO_UNIT: {
    title: "Có thuyết minh đề tài chờ đơn vị duyệt",
    next: "Mở hồ sơ để duyệt hoặc trả lại chủ nhiệm.",
  },
  UNIT_APPROVED: {
    title: "Đơn vị chủ trì đã duyệt đề tài",
    next: "Đề tài chuyển sang giai đoạn thực hiện.",
  },
  UNIT_RETURNED: {
    title: "Đơn vị chủ trì đã trả lại thuyết minh đề tài",
    next: "Mở hồ sơ để xem lý do.",
  },
  TO_ACCEPTANCE: {
    title: "Có báo cáo tổng kết chờ đơn vị nghiệm thu",
    next: "Mở hồ sơ để đọc báo cáo và ghi kết quả nghiệm thu.",
  },
  ACCEPTANCE_RECORDED: {
    title: "Đề tài đã có kết quả nghiệm thu",
    next: "Mở hồ sơ để xem kết quả và nhận xét.",
  },
};

/** Một sự kiện NOTIFY cho mỗi nhóm người nhận; không có ai để báo thì trả mảng rỗng. */
export function buildResearchProgressEvents(
  input: ResearchProgressInput,
): readonly NotifyOutboxEvent[] {
  const recipientIds = [...new Set(input.recipientIds)].sort();
  const { title, next } = COPY[input.kind];
  const projectTitle = input.projectTitle?.trim() ?? "";
  const events: NotifyOutboxEvent[] = [];
  for (let start = 0; start < recipientIds.length; start += NOTIFY_MAX_RECIPIENTS) {
    events.push(
      buildNotifyEvent({
        aggregateType: "RESEARCH_PROJECT",
        aggregateId: input.projectId,
        dedupeKey: `rs:${input.kind}:${input.transitionKey}:${start / NOTIFY_MAX_RECIPIENTS}`,
        type: `RESEARCH_${input.kind}`,
        eventGroup: "ROLE_EVENTS",
        recipientIds: recipientIds.slice(start, start + NOTIFY_MAX_RECIPIENTS),
        title,
        body: projectTitle === "" ? next : `Đề tài “${projectTitle}”. ${next}`,
        linkPath: `/research/${input.projectId}`,
      }),
    );
  }
  return events;
}
