// Báo Giám khảo khi được giao bài hoặc bài được chuyển cho người khác (B07, QT9).
import { buildNotifyEvent, type NotifyOutboxEvent } from "./event";
import { formatNotificationTime } from "./time";

const TITLE_IN_BODY_MAX_LENGTH = 300;

export interface JudgeAssignmentNoticeInput {
  readonly kind: "ASSIGNED" | "REPLACED";
  readonly judgeId: string;
  readonly roundId: string;
  readonly roundName: string;
  readonly competitionTitle: string;
  /** Các phân công vừa tạo hoặc vừa bị thay trong một thao tác, gộp thành một thông báo. */
  readonly assignmentIds: readonly [string, ...string[]];
  readonly dueAt: Date | null;
}

/** Không ghi tên đội: nội dung này đi qua thư. */
export function buildJudgeAssignmentEvent(input: JudgeAssignmentNoticeInput): NotifyOutboxEvent {
  const count = input.assignmentIds.length;
  const place = `Cuộc thi “${input.competitionTitle.slice(0, TITLE_IN_BODY_MAX_LENGTH)}”, ${input.roundName}.`;
  const deadline = input.dueAt ? ` Hạn chấm: ${formatNotificationTime(input.dueAt)}.` : "";
  const copy =
    input.kind === "ASSIGNED"
      ? {
          type: "JUDGE_ASSIGNED",
          title: `Bạn được phân công chấm ${count} bài`,
          body: `${place}${deadline} Xem trong danh sách bài chấm.`,
        }
      : {
          type: "JUDGE_ASSIGNMENT_REPLACED",
          title: `${count} bài chấm không còn giao cho bạn`,
          body: `${place} Ban tổ chức đã chuyển phần chấm này, bạn không cần chấm tiếp.`,
        };
  return buildNotifyEvent({
    ...copy,
    aggregateType: "ROUND",
    aggregateId: input.roundId,
    // Mã phân công không dùng lại nên một mã đại diện đủ phân biệt từng thao tác.
    dedupeKey: `judge:${input.kind}:${[...input.assignmentIds].sort()[0]}`,
    eventGroup: "ROLE_EVENTS",
    recipientIds: [input.judgeId],
    linkPath: "/judge/assignments",
  });
}
