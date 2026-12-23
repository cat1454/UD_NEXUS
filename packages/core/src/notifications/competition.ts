// Thông báo cho đơn vị quản lý trực tiếp khi cuộc thi của đơn vị trực thuộc phát hành (ADR-44, T-432).
// Chỉ để biết, cấp trên không phải duyệt.
import { buildNotifyEvent, type NotifyOutboxEvent } from "./event";

export interface ChildCompetitionPublishedInput {
  readonly competitionId: string;
  readonly slug: string;
  readonly title: string;
  readonly unitName: string;
  readonly recipientIds: readonly string[];
}

export function buildChildCompetitionPublishedEvent(
  input: ChildCompetitionPublishedInput,
): NotifyOutboxEvent {
  return buildNotifyEvent({
    aggregateType: "COMPETITION",
    aggregateId: input.competitionId,
    dedupeKey: `child-competition-published:${input.competitionId}`,
    type: "CHILD_COMPETITION_PUBLISHED",
    eventGroup: "ROLE_EVENTS",
    recipientIds: [...input.recipientIds],
    title: "Đơn vị trực thuộc vừa phát hành cuộc thi",
    body: `${input.unitName.trim().slice(0, 120)} vừa phát hành cuộc thi ${input.title.trim().slice(0, 160)}.`,
    linkPath: `/competitions/${input.slug}`,
  });
}
