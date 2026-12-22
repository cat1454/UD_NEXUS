import { describe, expect, it } from "vitest";

import {
  createMentorFeedbackEndpoint,
  createMentorSlotEndpoint,
  updateMentorSlotEndpoint,
} from "./mentor-endpoints";

const COMP_ID = "01950000-0000-7000-8000-000000000001";
const ROUND_ID = "01950000-0000-7000-8000-000000000002";

describe("mentor-endpoints validation (T-093)", () => {
  it("accepts valid createMentorSlot payload and trims location", () => {
    const parsed = createMentorSlotEndpoint.body!.safeParse({
      competitionId: COMP_ID,
      roundId: ROUND_ID,
      startsAt: "2026-12-25T09:00:00.000Z",
      endsAt: "2026-12-25T10:00:00.000Z",
      location: "  Phòng B102  ",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.location).toBe("Phòng B102");
    }
  });

  it("maps blank location string to null", () => {
    const parsed = createMentorSlotEndpoint.body!.safeParse({
      competitionId: COMP_ID,
      startsAt: "2026-12-25T09:00:00.000Z",
      endsAt: "2026-12-25T10:00:00.000Z",
      location: "   ",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.location).toBeNull();
    }
  });

  it("rejects createMentorSlot when endsAt <= startsAt", () => {
    const parsed = createMentorSlotEndpoint.body!.safeParse({
      competitionId: COMP_ID,
      startsAt: "2026-12-25T10:00:00.000Z",
      endsAt: "2026-12-25T10:00:00.000Z",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects empty updateMentorSlot payload", () => {
    const parsed = updateMentorSlotEndpoint.body!.safeParse({});
    expect(parsed.success).toBe(false);
  });

  it("rejects updateMentorSlot when endsAt <= startsAt", () => {
    const parsed = updateMentorSlotEndpoint.body!.safeParse({
      startsAt: "2026-12-25T11:00:00.000Z",
      endsAt: "2026-12-25T10:00:00.000Z",
    });
    expect(parsed.success).toBe(false);
  });

  it("accepts valid updateMentorSlot with only location", () => {
    const parsed = updateMentorSlotEndpoint.body!.safeParse({
      location: "https://meet.google.com/abc-defg-hij",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects blank feedback content", () => {
    const parsed = createMentorFeedbackEndpoint.body!.safeParse({ content: "   " });
    expect(parsed.success).toBe(false);
  });

  it("accepts trimmed feedback content", () => {
    const parsed = createMentorFeedbackEndpoint.body!.safeParse({
      content: "  Nên làm rõ số liệu thử nghiệm.  ",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.content).toBe("Nên làm rõ số liệu thử nghiệm.");
    }
  });
});
