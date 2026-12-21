import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

export async function createRoundResultsFixture(db: PrismaClient, now: Date) {
  const factories = createTestFactories(db);
  const university = await factories.university();
  const organizer = await factories.user({ systemRole: "STAFF" });
  const student = await factories.user({ universityId: university.id });
  const unit = await factories.organizerUnit({ contactUserId: organizer.id });
  await db.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
  });
  const competition = await factories.competition({
    organizerUnitId: unit.id,
    createdById: organizer.id,
    status: "JUDGING",
  });
  const round = await db.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Round 1",
      status: "JUDGING",
      opensAt: new Date(now.getTime() - 86_400_000),
      submissionDeadline: now,
    },
  });
  const rubric = await db.rubricCriterion.createManyAndReturn({
    data: [1, 2, 3].map((n) => ({
      competitionId: competition.id,
      name: `Criterion ${n}`,
      displayOrder: 4 - n,
      tieBreakPriority: n,
    })),
  });

  async function addJudge() {
    const judge = await factories.user();
    await db.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId: competition.id,
        email: judge.email,
        tokenHash: randomBytes(32).toString("hex"),
        status: "ACCEPTED",
        acceptedById: judge.id,
        acceptedAt: now,
        coiDeclaredAt: now,
        createdAt: now,
        invitedById: organizer.id,
      },
    });
    return judge;
  }

  const judges = [await addJudge(), await addJudge()];
  const teams = [];
  for (const name of ["Team A", "Team B", "Team C"]) {
    const team = await db.team.create({
      data: { name, competitionId: competition.id, source: "DIRECT" },
    });
    const submission = await db.submission.create({
      data: { teamId: team.id, roundId: round.id, status: "UNDER_REVIEW" },
    });
    const scores = [];
    for (const judge of judges) {
      const assignment = await db.judgeAssignment.create({
        data: {
          competitionId: competition.id,
          roundId: round.id,
          submissionId: submission.id,
          judgeId: judge.id,
          assignedById: organizer.id,
          status: "LOCKED",
        },
      });
      const value = name === "Team C" ? 7 : 8;
      scores.push(
        await db.score.create({
          data: {
            assignmentId: assignment.id,
            submissionId: submission.id,
            status: "LOCKED",
            lockedAt: now,
            average: value,
            scoreItems: { create: rubric.map(({ id }) => ({ criterionId: id, value })) },
          },
        }),
      );
    }
    teams.push({ ...team, scores });
  }
  const [a, b, c] = teams;
  await db.teamMember.create({
    data: {
      competitionId: competition.id,
      teamId: a!.id,
      userId: student.id,
      universityId: university.id,
      role: "LEADER",
      joinedAt: new Date(now.getTime() - 60_000),
    },
  });
  const payload = {
    results: [
      {
        teamId: a!.id,
        outcome: "AWARDED",
        awardTitle: "Giải thử nghiệm",
        medal: "GOLD",
        publicSummary: "Tóm tắt công khai",
        councilComment: "Nhận xét riêng",
      },
      { teamId: b!.id, outcome: "ADVANCED" },
      { teamId: c!.id, outcome: "ELIMINATED" },
    ],
    tieDecisions: [
      {
        teamIds: [a!.id, b!.id],
        orderedTeamIds: [b!.id, a!.id],
        reason: "Quyết định của Hội đồng",
      },
    ],
  };
  return { organizer, student, judges, competition, round, teams, payload };
}
