import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { CompetitionMentorItem } from "@/lib/mentoring/organizer-client";

import { MentorList } from "./mentor-list";

const mentor = (overrides: Partial<CompetitionMentorItem>): CompetitionMentorItem => ({
  invitationId: "0194b4d2-8a4f-7b20-9a10-000000000901",
  mentorId: "0194b4d2-8a4f-7b20-9a10-000000000902",
  name: "Trần Thị B",
  invitationStatus: "ACCEPTED",
  upcomingBookingCount: 0,
  ...overrides,
});
const render = (...mentors: CompetitionMentorItem[]) =>
  renderToStaticMarkup(<MentorList competitionId="c-1" mentors={mentors} onRevoked={vi.fn()} />);

describe("MentorList (SC-27, D21)", () => {
  it("cho rút Cố vấn đã nhận lời và thu hồi lời mời đang chờ", () => {
    expect(render(mentor({}))).toContain("Rút Trần Thị B");
    const pending = render(mentor({ name: null, mentorId: null, invitationStatus: "PENDING" }));
    expect(pending).toContain("Thu hồi Lời mời #");
    expect(pending).toContain("Chờ nhận lời");
  });

  it("chặn rút khi còn lịch hẹn sắp tới và nêu lý do", () => {
    expect(render(mentor({ upcomingBookingCount: 2 }))).toContain("Còn lịch hẹn sắp tới với đội");
  });

  it.each(["REVOKED", "EXPIRED"] as const)("lời mời %s không còn thao tác", (invitationStatus) => {
    expect(render(mentor({ invitationStatus }))).not.toContain("<button");
  });
});
