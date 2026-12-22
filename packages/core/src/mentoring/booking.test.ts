import { describe, expect, it } from "vitest";

import { buildMentorBookingEvents, decideMentorBookingCancel, mentorSessionQuota } from "./booking";

const NOW = new Date("2026-12-22T10:00:00.000Z");
const ID = (n: number) => `01950000-0000-7000-8000-00000000000${n}`;

describe("mentorSessionQuota", () => {
  it("tính số buổi còn lại", () => {
    expect(mentorSessionQuota(3, 1).remainingSessions).toBe(2);
    expect(mentorSessionQuota(3, 3).remainingSessions).toBe(0);
  });

  it("không trả số âm khi BTC hạ hạn mức dưới số đã đặt", () => {
    expect(mentorSessionQuota(1, 3)).toEqual({
      maxSessions: 1,
      usedSessions: 3,
      remainingSessions: 0,
    });
  });
});

describe("decideMentorBookingCancel", () => {
  const later = new Date(NOW.getTime() + 1);
  it.each([
    ["BOOKED", later, "CANCEL"],
    ["BOOKED", NOW, "STARTED"],
    ["DONE", later, "DONE"],
    ["CANCELLED", NOW, "ALREADY_CANCELLED"],
  ] as const)("%s lúc %s → %s", (status, startsAt, expected) => {
    expect(decideMentorBookingCancel({ status, startsAt }, NOW)).toBe(expected);
  });
});

describe("buildMentorBookingEvents", () => {
  const notice = {
    bookingId: ID(1),
    teamId: ID(2),
    teamName: "Đội Phoenix",
    mentorId: ID(3),
    memberIds: [ID(4), ID(5)],
    startsAt: NOW,
  };

  it("báo cho đội và Cố vấn bằng hai sự kiện, giờ theo GMT+7", () => {
    const [team, mentor] = buildMentorBookingEvents("BOOKED", notice);
    expect(team?.payload).toMatchObject({
      type: "MENTOR_BOOKING_BOOKED",
      recipientIds: [ID(4), ID(5)],
      linkPath: `/teams/${ID(2)}/mentoring`,
    });
    expect(team?.payload.body).toContain("17:00");
    expect(mentor?.payload).toMatchObject({ recipientIds: [ID(3)], linkPath: "/mentor/slots" });
  });

  it("đặt và hủy dùng khóa chống trùng khác nhau", () => {
    const keys = (["BOOKED", "CANCELLED"] as const).flatMap((kind) =>
      buildMentorBookingEvents(kind, notice).map((event) => event.idempotencyKey),
    );
    expect(new Set(keys).size).toBe(4);
  });

  it("không báo hai lần cho Cố vấn cũng là thành viên đội", () => {
    const events = buildMentorBookingEvents("BOOKED", { ...notice, memberIds: [ID(3)] });
    expect(events).toHaveLength(1);
  });
});
