// Thông báo công bố kết quả (B09, QT10, T-065). Nội dung trung tính: Lớp 2 (đạt hay không) chỉ xem
// được ở trang kết quả bảo mật của đội, nên email và thông báo không nêu kết quả.
import { buildNotifyEvent, type NotifyOutboxEvent } from "./event";

export interface ResultsPublishedInput {
  readonly roundId: string;
  readonly teamId: string;
  readonly roundName: string;
  /** Thành viên đang hoạt động của đội; rỗng thì không có gì để phát. */
  readonly recipientIds: readonly string[];
}

/** Một sự kiện mỗi đội; khóa chống trùng theo (vòng, đội) nên công bố chạy lại không báo hai lần. */
export function buildResultsPublishedEvent(input: ResultsPublishedInput): NotifyOutboxEvent {
  return buildNotifyEvent({
    aggregateType: "TEAM",
    aggregateId: input.teamId,
    dedupeKey: `results-published:${input.roundId}:${input.teamId}`,
    type: "RESULTS_PUBLISHED",
    eventGroup: "RESULTS",
    recipientIds: [...input.recipientIds],
    title: "Kết quả vòng thi đã được công bố",
    body: `Kết quả ${input.roundName.trim().slice(0, 120)} đã được công bố. Mở trang kết quả của đội để xem.`,
    linkPath: `/teams/${input.teamId}`,
  });
}

export interface ExtraAwardGrantedInput {
  readonly awardId: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly awardTitle: string;
  readonly competitionTitle: string;
  readonly recipientIds: readonly string[];
}

/** Giải phụ đã công khai ngay khi trao nên thông báo nêu được tên giải. Khóa theo giải nên không báo trùng. */
export function buildExtraAwardGrantedEvent(input: ExtraAwardGrantedInput): NotifyOutboxEvent {
  return buildNotifyEvent({
    aggregateType: "TEAM",
    aggregateId: input.teamId,
    dedupeKey: `extra-award:${input.awardId}`,
    type: "EXTRA_AWARD_GRANTED",
    eventGroup: "RESULTS",
    recipientIds: [...input.recipientIds],
    title: "Đội của bạn được trao thêm giải",
    body: `${input.teamName} nhận giải “${input.awardTitle}” tại ${input.competitionTitle}.`,
    linkPath: `/teams/${input.teamId}/results`,
  });
}
