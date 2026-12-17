import { describe, expect, it } from "vitest";

import { NOTIFY_EVENT_TYPE, notifyPayloadSchema } from "./event";
import { buildResearchInvitationExpiredEvent } from "./research";

const projectId = "01940000-0000-7000-8000-000000000010";
const invitationId = "01940000-0000-7000-8000-000000000011";
const inviteeUserId = "01940000-0000-7000-8000-000000000012";

describe("buildResearchInvitationExpiredEvent", () => {
  it("dựng sự kiện Outbox NOTIFY hợp lệ cho lời mời hết hiệu lực khi gửi thuyết minh", () => {
    const event = buildResearchInvitationExpiredEvent({
      projectId,
      invitationId,
      inviteeUserId,
      submissionRound: 0,
    });

    expect(event).toMatchObject({
      aggregateType: "RESEARCH_PROJECT",
      aggregateId: projectId,
      eventType: NOTIFY_EVENT_TYPE,
      idempotencyKey: `notify:research-inv-exp:${invitationId}:r0`,
    });
    expect(notifyPayloadSchema.parse(event.payload)).toEqual({
      type: "RESEARCH_INVITATION_EXPIRED",
      eventGroup: "ROLE_EVENTS",
      recipientIds: [inviteeUserId],
      title: "Lời mời tham gia đề tài NCKH đã hết hiệu lực",
      body: "Chủ nhiệm đã gửi thuyết minh nên lời mời đang chờ của bạn đã hết hiệu lực.",
      linkPath: "/research",
    });
  });

  it("sinh khóa chống trùng khác nhau giữa các vòng gửi lại của cùng một dòng lời mời", () => {
    const round0 = buildResearchInvitationExpiredEvent({
      projectId,
      invitationId,
      inviteeUserId,
      submissionRound: 0,
    });
    const round2 = buildResearchInvitationExpiredEvent({
      projectId,
      invitationId,
      inviteeUserId,
      submissionRound: 2,
    });
    expect(round0.idempotencyKey).not.toBe(round2.idempotencyKey);
  });

  it("từ chối submissionRound âm hoặc không nguyên", () => {
    expect(() =>
      buildResearchInvitationExpiredEvent({
        projectId,
        invitationId,
        inviteeUserId,
        submissionRound: -1,
      }),
    ).toThrow(RangeError);
    expect(() =>
      buildResearchInvitationExpiredEvent({
        projectId,
        invitationId,
        inviteeUserId,
        submissionRound: 1.5,
      }),
    ).toThrow(RangeError);
  });
});
