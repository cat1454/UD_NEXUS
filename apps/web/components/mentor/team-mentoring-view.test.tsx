import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { AvailableMentorSlots, TeamMentorBooking } from "@/lib/mentoring/team-endpoints";

import {
  canCancelBooking,
  cancelMentorBooking,
  formatSessionTime,
  groupSlotsByMentor,
} from "./team-mentoring-model";
import { AvailableSlotList, TeamBookingList, TeamFeedbackList } from "./team-mentoring-view";

const NOW = Date.parse("2026-12-22T10:00:00.000Z");
const slot = (slotId: string, mentorId: string) => ({
  slotId,
  mentorId,
  mentorName: `Cố vấn ${mentorId}`,
  roundId: "r1",
  startsAt: "2026-12-25T02:00:00.000Z",
  endsAt: "2026-12-25T03:00:00.000Z",
});
const available = (remainingSessions: number): AvailableMentorSlots => ({
  teamId: "t1",
  rounds: [
    {
      roundId: "r1",
      roundName: "Vòng 1",
      maxSessions: 2,
      usedSessions: 2 - remainingSessions,
      remainingSessions,
    },
  ],
  slots: [slot("s1", "A"), slot("s2", "B"), slot("s3", "A")],
});
const booking = (patch: Partial<TeamMentorBooking> = {}): TeamMentorBooking => ({
  bookingId: "b1",
  slotId: "s1",
  roundId: "r1",
  roundName: "Vòng 1",
  mentorName: "Cố vấn A",
  startsAt: "2026-12-25T02:00:00.000Z",
  endsAt: "2026-12-25T03:00:00.000Z",
  location: null,
  status: "BOOKED",
  ...patch,
});
const renderSlots = (data: AvailableMentorSlots) =>
  renderToStaticMarkup(
    <AvailableSlotList available={data} bookingSlotId={null} onBook={() => undefined} />,
  );
const renderBookings = (item: TeamMentorBooking) =>
  renderToStaticMarkup(<TeamBookingList bookings={[item]} now={NOW} onCancel={() => undefined} />);

describe("SC-11 lịch cố vấn (T-094)", () => {
  it("gom khung giờ theo Cố vấn", () => {
    const groups = groupSlotsByMentor(available(1).slots);
    expect(groups.map((group) => [group.mentorId, group.slots.length])).toEqual([
      ["A", 2],
      ["B", 1],
    ]);
  });

  it("còn lượt thì có nút Đặt lịch, hết lượt thì thay bằng thông báo", () => {
    expect(renderSlots(available(1)).match(/<button/g)).toHaveLength(3);
    const exhausted = renderSlots(available(0));
    expect(exhausted).not.toContain("<button");
    expect(exhausted).toContain("Đội đã hết lượt đặt của vòng");
  });

  it("không có khung giờ thì hiện trạng thái trống", () => {
    expect(renderSlots({ ...available(1), slots: [] })).toContain("Chưa có khung giờ");
  });

  it("chỉ cho hủy lịch BOOKED chưa bắt đầu", () => {
    expect(canCancelBooking(booking(), NOW)).toBe(true);
    expect(canCancelBooking(booking({ status: "DONE" }), NOW)).toBe(false);
    expect(canCancelBooking(booking({ startsAt: new Date(NOW).toISOString() }), NOW)).toBe(false);
    expect(renderBookings(booking({ status: "CANCELLED" }))).not.toContain("<button");
  });

  it("chỉ biến địa điểm https thành liên kết", () => {
    expect(renderBookings(booking({ location: "https://meet.example.com/a" }))).toContain("<a ");
    expect(renderBookings(booking({ location: "javascript:alert(1)" }))).not.toContain("<a ");
  });

  it("hiển thị góp ý dạng văn bản, không chèn HTML", () => {
    const html = renderToStaticMarkup(
      <TeamFeedbackList
        feedbacks={[
          { ...booking(), feedbackId: "f1", content: "<b>Tốt</b>", createdAt: booking().startsAt },
        ]}
      />,
    );
    expect(html).toContain("&lt;b&gt;Tốt&lt;/b&gt;");
  });

  it("định dạng giờ theo GMT+7", () => {
    expect(formatSessionTime(booking().startsAt, booking().endsAt)).toMatch(
      /^09:00 – 10:00, .*25\/12\/2026$/,
    );
  });

  it("hủy lịch nhận 204 không có thân", async () => {
    const fetchImpl = vi.fn<typeof fetch>((_input, init) =>
      Promise.resolve(
        init?.method === "DELETE"
          ? new Response(null, { status: 204 })
          : Response.json({ csrfToken: "csrf" }),
      ),
    );
    await expect(cancelMentorBooking("t1", "b1", { fetchImpl })).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenLastCalledWith(
      "/api/v1/teams/t1/mentor-bookings/b1",
      expect.objectContaining({ method: "DELETE" }),
    );
  });
});
