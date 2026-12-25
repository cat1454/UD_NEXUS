import type { Prisma } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

import { loadJudgeEligibilityForTeams } from "./eligibility-data";

describe("batched QT9 eligibility", () => {
  it("loads each fact once per competition and keeps faculty, roster and mentor checks", async () => {
    const teamIds = ["clear", "direct", "mentor", "stale", "pending", "faculty-conflict"];
    const tx = {
      invitation: {
        findFirst: vi.fn().mockResolvedValue({
          status: "ACCEPTED",
          coiDeclaredAt: new Date(),
          facultyReviewVersion: "current-version",
        }),
      },
      judgeConflict: {
        findMany: vi.fn().mockResolvedValue([
          { teamId: null, faculty: "Faculty A" },
          { teamId: "direct", faculty: null },
        ]),
      },
      teamMember: {
        findMany: vi
          .fn()
          .mockResolvedValue(teamIds.map((teamId) => ({ teamId, id: `${teamId}-member` }))),
      },
      mentorBooking: {
        findMany: vi.fn().mockResolvedValue([{ teamId: "mentor", status: "DONE" }]),
      },
      researchCompetitionLink: { findMany: vi.fn().mockResolvedValue([]) },
      judgeFacultyReview: {
        findMany: vi.fn().mockResolvedValue([
          { teamId: "clear", status: "CLEARED", rosterMemberIds: ["clear-member"] },
          { teamId: "direct", status: "CLEARED", rosterMemberIds: ["direct-member"] },
          { teamId: "mentor", status: "CLEARED", rosterMemberIds: ["mentor-member"] },
          { teamId: "stale", status: "CLEARED", rosterMemberIds: ["old-member"] },
          // The latest review has a stale roster; do not fall back to an older one.
          { teamId: "stale", status: "CLEARED", rosterMemberIds: ["stale-member"] },
          {
            teamId: "faculty-conflict",
            status: "CONFLICT",
            rosterMemberIds: ["faculty-conflict-member"],
          },
        ]),
      },
    };

    const result = await loadJudgeEligibilityForTeams(tx as unknown as Prisma.TransactionClient, {
      competitionId: "competition",
      judgeId: "judge",
      teamIds: [...teamIds, "clear"],
    });
    expect([...result].map(([teamId, eligibility]) => [teamId, eligibility.status])).toEqual([
      ["clear", "ELIGIBLE"],
      ["direct", "COI_CONFLICT"],
      ["mentor", "COI_CONFLICT"],
      ["stale", "FACULTY_REVIEW_PENDING"],
      ["pending", "FACULTY_REVIEW_PENDING"],
      ["faculty-conflict", "COI_CONFLICT"],
    ]);
    expect(tx.invitation.findFirst).toHaveBeenCalledTimes(1);
    expect(tx.judgeConflict.findMany).toHaveBeenCalledTimes(1);
    expect(tx.teamMember.findMany).toHaveBeenCalledTimes(1);
    expect(tx.mentorBooking.findMany).toHaveBeenCalledTimes(1);
    expect(tx.judgeFacultyReview.findMany).toHaveBeenCalledTimes(1);
    expect(tx.mentorBooking.findMany).toHaveBeenCalledWith({
      where: {
        teamId: { in: teamIds },
        status: { in: ["BOOKED", "DONE"] },
        slot: { competitionId: "competition", mentorId: "judge" },
      },
      select: { teamId: true, status: true },
    });
    expect(tx.judgeFacultyReview.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          competitionId: "competition",
          judgeId: "judge",
          teamId: { in: teamIds },
          facultyReviewVersion: "current-version",
        },
        orderBy: [{ reviewedAt: "desc" }, { id: "desc" }],
      }),
    );

    const error = new Error("mentor history unavailable");
    tx.mentorBooking.findMany.mockRejectedValueOnce(error);
    await expect(
      loadJudgeEligibilityForTeams(tx as unknown as Prisma.TransactionClient, {
        competitionId: "competition",
        judgeId: "judge",
        teamIds,
      }),
    ).rejects.toBe(error);
  });
});
