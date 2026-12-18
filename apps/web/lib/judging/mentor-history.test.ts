import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";
import { getJudgeMentorHistoryStatuses } from "./mentor-history";

describe("QT9 mentor history reader", () => {
  it("reads only BOOKED/DONE bookings for this team, competition, and mentor", async () => {
    const findMany = vi.fn().mockResolvedValue([{ status: "DONE" }, { status: "BOOKED" }]);
    const db = { mentorBooking: { findMany } } as unknown as PrismaClient;

    await expect(
      getJudgeMentorHistoryStatuses(db, {
        competitionId: "0193b000-0000-7000-8000-000000000201",
        judgeId: "0193b000-0000-7000-8000-000000000101",
        teamId: "0193b000-0000-7000-8000-000000000301",
      }),
    ).resolves.toEqual(["DONE", "BOOKED"]);
    expect(findMany).toHaveBeenCalledWith({
      where: {
        teamId: "0193b000-0000-7000-8000-000000000301",
        status: { in: ["BOOKED", "DONE"] },
        slot: {
          competitionId: "0193b000-0000-7000-8000-000000000201",
          mentorId: "0193b000-0000-7000-8000-000000000101",
        },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { status: true },
    });
  });

  it("propagates read failures instead of treating missing history as no conflict", async () => {
    const error = new Error("mentor booking store unavailable");
    const db = {
      mentorBooking: { findMany: vi.fn().mockRejectedValue(error) },
    } as unknown as PrismaClient;

    await expect(
      getJudgeMentorHistoryStatuses(db, {
        competitionId: "0193b000-0000-7000-8000-000000000201",
        judgeId: "0193b000-0000-7000-8000-000000000101",
        teamId: "0193b000-0000-7000-8000-000000000301",
      }),
    ).rejects.toBe(error);
  });
});
