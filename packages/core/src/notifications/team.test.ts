import { describe, expect, it } from "vitest";

import { deliveryChannels } from "./channels";
import {
  buildTeamApplicationDecidedEvent,
  buildTeamApplicationSubmittedEvent,
  buildTeamCreatedFromContactEvent,
  buildTeamMemberJoinedEvent,
} from "./team";

const TEAM = "0194f000-0000-7000-8000-0000000000f1";
const LEADER = "0194f000-0000-7000-8000-00000000000a";
const FIRST_JOIN = "0194f000-0000-7000-8000-0000000000b1";
const SECOND_JOIN = "0194f000-0000-7000-8000-0000000000b2";

const joined = (membershipId: string) =>
  buildTeamMemberJoinedEvent({ teamId: TEAM, membershipId, leaderUserId: LEADER });

describe("buildTeamMemberJoinedEvent", () => {
  it("gửi cho Trưởng nhóm, gắn với đội và dẫn tới trang đội", () => {
    expect(joined(FIRST_JOIN)).toMatchObject({
      aggregateType: "TEAM",
      aggregateId: TEAM,
      idempotencyKey: `notify:team-joined:${FIRST_JOIN}`,
      payload: {
        type: "TEAM_MEMBER_JOINED",
        eventGroup: "ROLE_EVENTS",
        recipientIds: [LEADER],
        linkPath: `/teams/${TEAM}`,
      },
    });
  });

  it("rời đội rồi vào lại là lần gia nhập mới nên có khóa chống trùng khác", () => {
    expect(joined(SECOND_JOIN).idempotencyKey).not.toBe(joined(FIRST_JOIN).idempotencyKey);
  });

  it("Trưởng nhóm là sinh viên chỉ nhận trong ứng dụng", () => {
    expect(deliveryChannels("STUDENT", joined(FIRST_JOIN).payload.eventGroup, [])).toEqual([
      "IN_APP",
    ]);
  });
});

describe("buildTeamCreatedFromContactEvent", () => {
  it("chỉ báo cho người được thêm vào đội, dẫn tới trang đội và không nêu danh tính", () => {
    const event = buildTeamCreatedFromContactEvent({ teamId: TEAM, memberUserId: LEADER });
    expect(event).toMatchObject({
      idempotencyKey: `notify:team-from-contact:${TEAM}`,
      payload: {
        type: "TEAM_CREATED_FROM_CONTACT",
        eventGroup: "ROLE_EVENTS",
        recipientIds: [LEADER],
        linkPath: `/teams/${TEAM}`,
      },
    });
  });
});

describe("thông báo đơn vào đội", () => {
  it("báo Trưởng nhóm một lần cho mỗi người nộp trên một tin", () => {
    const input = {
      teamId: TEAM,
      recruitmentId: FIRST_JOIN,
      applicantId: SECOND_JOIN,
      leaderUserId: LEADER,
    };
    expect(buildTeamApplicationSubmittedEvent(input)).toMatchObject({
      idempotencyKey: `notify:team-application:${FIRST_JOIN}:${SECOND_JOIN}`,
      payload: { recipientIds: [LEADER], linkPath: `/teams/${TEAM}` },
    });
  });

  it.each([
    [true, "TEAM_APPLICATION_ACCEPTED", `/teams/${TEAM}`],
    [false, "TEAM_APPLICATION_REJECTED", "/teams"],
  ])("báo kết quả cho người nộp, accepted=%s", (accepted, type, linkPath) => {
    const event = buildTeamApplicationDecidedEvent({
      teamId: TEAM,
      applicationId: FIRST_JOIN,
      applicantId: SECOND_JOIN,
      accepted,
    });
    expect(event.payload).toMatchObject({ type, linkPath, recipientIds: [SECOND_JOIN] });
  });
});
