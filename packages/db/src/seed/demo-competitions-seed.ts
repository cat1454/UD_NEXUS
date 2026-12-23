// Ghi cuộc thi mẫu (T-121) vào CSDL. Mỗi bản ghi được tìm theo khóa tự nhiên (slug, seq, tên đội, cặp bài
// nộp – giám khảo...) rồi đưa về đúng trạng thái mẫu, nên chạy lại nhiều lần không nhân bản và kịch bản thử
// luôn lặp lại được. Phần tính toán (mốc thời gian, điểm từng tiêu chí, phân giám khảo) là hàm thuần để test.
import { createHash } from "node:crypto";

import { type Prisma } from "../generated/prisma/client";

import { type DemoAccount } from "./demo-accounts";
import {
  DEMO_COMPETITIONS,
  DEMO_ORGANIZER_KEY,
  DEMO_ORGANIZER_UNITS,
  type DemoCompetition,
  type DemoEntry,
  type DemoMoment,
  type DemoRound,
  type JudgingProgress,
} from "./demo-competitions";

type Tx = Prisma.TransactionClient;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Giờ Việt Nam (UTC+7), không có giờ mùa hè. */
const VN_OFFSET_MS = 7 * HOUR_MS;
const DEFAULT_HOUR = 20;
const INVITATION_TTL_MS = 7 * DAY_MS;
/** Độ lệch điểm từng tiêu chí quanh điểm mục tiêu; tổng bằng 0 để trung bình bám sát mục tiêu. */
const SCORE_OFFSETS = [0.3, -0.2, 0.1, -0.4, 0.2, 0, -0.1, 0.4, -0.3] as const;
/** Đường dẫn bài nộp dùng tên miền dành riêng cho ví dụ (RFC 2606), không trỏ tới tài liệu thật. */
const DEMO_LINK_HOST = "example.com";

/** Đổi mốc "N ngày nữa lúc H giờ (giờ Việt Nam)" thành thời điểm tuyệt đối. */
export function resolveMoment(moment: DemoMoment, now: Date): Date {
  const vnDayStart = Math.floor((now.getTime() + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS;
  return new Date(vnDayStart + moment.day * DAY_MS + (moment.hour ?? DEFAULT_HOUR) * HOUR_MS);
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function roundToHundredth(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Điểm từng tiêu chí (1–10, lẻ 0,1) của một giám khảo cho một bài, cố định theo vị trí đội và giám khảo. */
export function criterionScores(
  target: number,
  teamIndex: number,
  judgeIndex: number,
  criteriaCount: number,
): number[] {
  return Array.from({ length: criteriaCount }, (_, criterionIndex) => {
    const offset =
      SCORE_OFFSETS[(teamIndex * 3 + judgeIndex * 2 + criterionIndex) % SCORE_OFFSETS.length] ?? 0;
    return Math.min(10, Math.max(1, roundToTenth(target + offset)));
  });
}

export function average(values: readonly number[]): number {
  return roundToHundredth(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/**
 * Giám khảo được phân chấm bài: bỏ người cùng trường với thành viên đội. Mẫu chưa có khoa nên lấy trường
 * làm phép thử xung đột lợi ích chặt hơn QT9 (cùng khoa), tránh tạo phân công mà dịch vụ sẽ từ chối.
 */
export function eligibleJudges(
  judgeKeys: readonly string[],
  memberUniversityCodes: ReadonlySet<string>,
  universityOf: (key: string) => string | undefined,
): string[] {
  return judgeKeys.filter((key) => {
    const code = universityOf(key);
    return code === undefined || !memberUniversityCodes.has(code);
  });
}

/** Cứ bốn đội thì đội thứ tư nộp lần đầu còn thiếu mục, để tỷ lệ hồ sơ hợp lệ không tròn 100%. */
function isFirstSubmissionValid(teamIndex: number): boolean {
  return teamIndex % 4 !== 3;
}

export function entryProgress(entry: DemoEntry, judgeKey: string): JudgingProgress {
  return entry.progress?.[judgeKey] ?? "LOCKED";
}

/** Điểm trung bình theo các phiếu đã khóa của mỗi bài trong vòng; null khi chưa có phiếu khóa. */
export function entryAverages(
  competition: DemoCompetition,
  round: DemoRound,
  universityOf: (key: string) => string | undefined,
): Map<string, number | null> {
  const averages = new Map<string, number | null>();
  for (const entry of round.entries ?? []) {
    const teamIndex = competition.teams.findIndex((team) => team.key === entry.team);
    const team = competition.teams[teamIndex];
    if (!team) throw new Error(`Seed: đội "${entry.team}" không có trong ${competition.slug}.`);
    const codes = new Set(team.members.map((member) => universityOf(member) ?? ""));
    const locked = eligibleJudges(competition.judges, codes, universityOf).flatMap((judgeKey) =>
      entryProgress(entry, judgeKey) === "LOCKED"
        ? [
            average(
              criterionScores(
                entry.score,
                teamIndex,
                competition.judges.indexOf(judgeKey),
                competition.rubric.length,
              ),
            ),
          ]
        : [],
    );
    averages.set(entry.team, locked.length === 0 ? null : average(locked));
  }
  return averages;
}

/** Mã thông báo lời mời cố định theo phạm vi để seed lại tìm đúng bản ghi; không dùng được để nhận lời mời. */
function invitationTokenHash(slug: string, kind: string, userKey: string): string {
  return createHash("sha256").update(`seed-invitation:${slug}:${kind}:${userKey}`).digest("hex");
}

export interface DemoCompetitionContext {
  readonly now: Date;
  readonly universityIds: ReadonlyMap<string, string>;
  /** `key` tài khoản mẫu → id người dùng. */
  readonly userIds: ReadonlyMap<string, string>;
  readonly accounts: ReadonlyMap<string, DemoAccount>;
}

function need<V>(map: ReadonlyMap<string, V>, key: string, label: string): V {
  const value = map.get(key);
  if (value === undefined) throw new Error(`Seed: không tìm thấy ${label} "${key}".`);
  return value;
}

async function seedOrganizerUnits(
  tx: Tx,
  ctx: DemoCompetitionContext,
): Promise<Map<string, string>> {
  const organizer = need(ctx.accounts, DEMO_ORGANIZER_KEY, "tài khoản BTC");
  const organizerId = need(ctx.userIds, DEMO_ORGANIZER_KEY, "tài khoản BTC");
  const adminId = need(ctx.userIds, "admin", "tài khoản Admin");
  const ids = new Map<string, string>();

  for (const unit of DEMO_ORGANIZER_UNITS) {
    const universityId = need(ctx.universityIds, unit.universityCode, "mã trường");
    const fields = {
      unitType: unit.unitType,
      contactUserId: organizerId,
      contactName: organizer.fullName,
      contactEmail: organizer.email,
      status: "APPROVED",
      reviewNote: null,
      reviewedById: adminId,
    };
    const existing = await tx.organizerUnit.findFirst({
      where: { universityId, name: { equals: unit.name, mode: "insensitive" } },
      select: { id: true },
    });
    const row = existing
      ? await tx.organizerUnit.update({ where: { id: existing.id }, data: fields })
      : await tx.organizerUnit.create({
          data: { ...fields, universityId, name: unit.name, reviewedAt: ctx.now },
        });
    ids.set(unit.key, row.id);

    await tx.organizerMember.upsert({
      where: { organizerUnitId_userId: { organizerUnitId: row.id, userId: organizerId } },
      update: { role: "LEAD", revokedAt: null },
      create: { organizerUnitId: row.id, userId: organizerId, role: "LEAD", addedById: adminId },
    });
  }
  return ids;
}

async function seedInvitations(
  tx: Tx,
  ctx: DemoCompetitionContext,
  competition: DemoCompetition,
  competitionId: string,
): Promise<void> {
  const organizerId = need(ctx.userIds, DEMO_ORGANIZER_KEY, "tài khoản BTC");
  const grants = [
    ...competition.judges.map((key) => ({ kind: "JUDGE", key })),
    ...competition.mentors.map((key) => ({ kind: "MENTOR", key })),
  ];
  for (const { kind, key } of grants) {
    const account = need(ctx.accounts, key, "tài khoản");
    const fields = {
      kind,
      competitionId,
      organizerUnitId: null,
      memberRole: null,
      email: account.email.toLowerCase(),
      status: "ACCEPTED",
      invitedById: organizerId,
      acceptedById: need(ctx.userIds, key, "tài khoản"),
      acceptedAt: ctx.now,
      // Giám khảo mẫu đã khai báo không có xung đột lợi ích để vào được bàn chấm.
      coiDeclaredAt: kind === "JUDGE" ? ctx.now : null,
      revokedAt: null,
      revokedById: null,
    };
    await tx.invitation.upsert({
      where: { tokenHash: invitationTokenHash(competition.slug, kind, key) },
      update: fields,
      create: {
        ...fields,
        tokenHash: invitationTokenHash(competition.slug, kind, key),
        createdAt: ctx.now,
        expiresAt: new Date(ctx.now.getTime() + INVITATION_TTL_MS),
      },
    });
  }
}

async function seedTeams(
  tx: Tx,
  ctx: DemoCompetitionContext,
  competition: DemoCompetition,
  competitionId: string,
): Promise<Map<string, string>> {
  const teamIds = new Map<string, string>();
  for (const team of competition.teams) {
    const fields = {
      status: team.status,
      source: "DIRECT",
      neededAxis: team.neededAxis ?? null,
      projectSummary: `${team.projectTitle}. ${team.projectSummary}`,
    };
    const existing = await tx.team.findFirst({
      where: { competitionId, name: { equals: team.name, mode: "insensitive" } },
      select: { id: true },
    });
    const row = existing
      ? await tx.team.update({ where: { id: existing.id }, data: fields })
      : await tx.team.create({ data: { ...fields, competitionId, name: team.name } });
    teamIds.set(team.key, row.id);

    for (const [index, memberKey] of team.members.entries()) {
      const userId = need(ctx.userIds, memberKey, "thành viên");
      const account = need(ctx.accounts, memberKey, "thành viên");
      const role = index === 0 ? "LEADER" : "MEMBER";
      const active = await tx.teamMember.findFirst({
        where: { teamId: row.id, userId, leftAt: null },
        select: { id: true },
      });
      if (active) {
        await tx.teamMember.update({ where: { id: active.id }, data: { role } });
        continue;
      }
      await tx.teamMember.create({
        data: {
          teamId: row.id,
          competitionId,
          userId,
          universityId: need(ctx.universityIds, account.universityCode ?? "", "mã trường"),
          role,
        },
      });
    }
  }
  return teamIds;
}

interface RoundRefs {
  readonly competitionId: string;
  readonly roundId: string;
  readonly teamIds: ReadonlyMap<string, string>;
  readonly criterionIds: readonly string[];
}

async function seedSubmission(
  tx: Tx,
  ctx: DemoCompetitionContext,
  competition: DemoCompetition,
  round: DemoRound,
  refs: RoundRefs,
  entry: DemoEntry,
): Promise<string> {
  const team = competition.teams.find((item) => item.key === entry.team);
  if (!team) throw new Error(`Seed: đội "${entry.team}" không có trong ${competition.slug}.`);
  const teamId = need(refs.teamIds, entry.team, "đội");
  const leaderId = need(ctx.userIds, team.members[0] ?? "", "trưởng nhóm");
  const submittedAt = new Date(resolveMoment(round.submissionDeadline, ctx.now).getTime() - DAY_MS);

  const submission = await tx.submission.upsert({
    where: { teamId_roundId: { teamId, roundId: refs.roundId } },
    update: {},
    create: { teamId, roundId: refs.roundId },
    select: { id: true },
  });
  const url = `https://${DEMO_LINK_HOST}/ud-nexus-demo/${competition.slug}/${team.key}/slide`;
  const link = await tx.submissionLink.upsert({
    where: { submissionId_fieldKey: { submissionId: submission.id, fieldKey: "slideUrl" } },
    update: {
      url,
      host: DEMO_LINK_HOST,
      checkStatus: "PUBLIC_OK",
      failureReason: null,
      checkedAt: submittedAt,
    },
    create: {
      submissionId: submission.id,
      fieldKey: "slideUrl",
      url,
      host: DEMO_LINK_HOST,
      checkStatus: "PUBLIC_OK",
      checkedAt: submittedAt,
    },
    select: { id: true },
  });
  const manifestLink = { linkId: link.id, fieldKey: "slideUrl", url };
  const content = {
    fields: {
      solutionTitle: team.projectTitle,
      summary: team.projectSummary,
      problemStatement: `Dữ liệu mẫu: bối cảnh và vấn đề của đề tài "${team.projectTitle}".`,
      proposedSolution: `Dữ liệu mẫu: giải pháp và phương pháp của đội ${team.name}.`,
      impactAndFeasibility: "Dữ liệu mẫu: tác động dự kiến và kế hoạch triển khai.",
    },
    linksSnapshot: [manifestLink],
    filesSnapshot: [],
  };
  await tx.submissionVersion.upsert({
    where: { submissionId_versionNo: { submissionId: submission.id, versionNo: 1 } },
    update: { content, source: "OFFICIAL", createdById: leaderId },
    create: {
      submissionId: submission.id,
      versionNo: 1,
      content,
      source: "OFFICIAL",
      createdById: leaderId,
      createdAt: submittedAt,
    },
  });
  await tx.submission.update({
    where: { id: submission.id },
    data: {
      status: "SUBMITTED",
      currentVersionNo: 1,
      submittedVersionNo: 1,
      submittedAt,
      submittedById: leaderId,
      // Kết quả kiểm tra hồ sơ ở lần nộp đầu, để trang chỉ số cuộc thi (N11) có số liệu.
      firstReviewSnapshotStatus: "SNAPSHOTTED",
      firstReviewVerdict: isFirstSubmissionValid(competition.teams.indexOf(team))
        ? "OK"
        : "NEEDS_ATTENTION",
      firstReviewAt: submittedAt,
      officialLinkCheck: {
        version: 1,
        links: [
          {
            ...manifestLink,
            checkStatus: "PUBLIC_OK",
            failureReason: null,
            checkedAt: submittedAt.toISOString(),
          },
        ],
      },
    },
  });
  return submission.id;
}

async function seedJudging(
  tx: Tx,
  ctx: DemoCompetitionContext,
  competition: DemoCompetition,
  round: DemoRound,
  refs: RoundRefs,
  entry: DemoEntry,
  submissionId: string,
): Promise<void> {
  const team = competition.teams.find((item) => item.key === entry.team);
  if (!team) throw new Error(`Seed: đội "${entry.team}" không có trong ${competition.slug}.`);
  const teamIndex = competition.teams.indexOf(team);
  const organizerId = need(ctx.userIds, DEMO_ORGANIZER_KEY, "tài khoản BTC");
  const judgingDeadline = resolveMoment(round.judgingDeadline, ctx.now);
  // Phiếu khóa trước hạn chấm một ngày, nhưng không muộn hơn lúc chạy seed.
  const lockedAt = new Date(
    Math.min(judgingDeadline.getTime() - DAY_MS, ctx.now.getTime() - HOUR_MS),
  );
  const codes = new Set(team.members.map((key) => ctx.accounts.get(key)?.universityCode ?? ""));
  const universityOf = (key: string) => ctx.accounts.get(key)?.universityCode;

  for (const judgeKey of eligibleJudges(competition.judges, codes, universityOf)) {
    const judgeId = need(ctx.userIds, judgeKey, "giám khảo");
    const progress = entryProgress(entry, judgeKey);
    const assignmentStatus = progress;
    const existing = await tx.judgeAssignment.findFirst({
      where: { submissionId, judgeId, status: { not: "REPLACED" } },
      select: { id: true },
    });
    const assignment = existing
      ? await tx.judgeAssignment.update({
          where: { id: existing.id },
          data: { status: assignmentStatus, dueAt: judgingDeadline },
          select: { id: true },
        })
      : await tx.judgeAssignment.create({
          data: {
            competitionId: refs.competitionId,
            roundId: refs.roundId,
            submissionId,
            judgeId,
            status: assignmentStatus,
            dueAt: judgingDeadline,
            assignedById: organizerId,
          },
          select: { id: true },
        });

    if (progress === "ASSIGNED") {
      await tx.score.deleteMany({ where: { assignmentId: assignment.id } });
      continue;
    }

    const values = criterionScores(
      entry.score,
      teamIndex,
      competition.judges.indexOf(judgeKey),
      refs.criterionIds.length,
    );
    // Phiếu đang chấm dở mới nhập hai tiêu chí đầu.
    const filled = progress === "LOCKED" ? values : values.slice(0, 2);
    const scoreFields = {
      submissionId,
      status: progress === "LOCKED" ? "LOCKED" : "DRAFT",
      average: progress === "LOCKED" ? average(values) : null,
      comment: progress === "LOCKED" ? `Nhận xét mẫu cho đội ${team.name}.` : null,
      lockedAt: progress === "LOCKED" ? lockedAt : null,
      unlockedById: null,
      unlockReason: null,
    };
    const score = await tx.score.upsert({
      where: { assignmentId: assignment.id },
      update: scoreFields,
      create: { ...scoreFields, assignmentId: assignment.id },
      select: { id: true },
    });
    const filledIds = refs.criterionIds.slice(0, filled.length);
    await tx.scoreItem.deleteMany({
      where: { scoreId: score.id, criterionId: { notIn: filledIds } },
    });
    for (const [index, criterionId] of filledIds.entries()) {
      const value = (filled[index] ?? 1).toFixed(1);
      await tx.scoreItem.upsert({
        where: { scoreId_criterionId: { scoreId: score.id, criterionId } },
        update: { value },
        create: { scoreId: score.id, criterionId, value },
      });
    }
  }
}

async function seedResults(
  tx: Tx,
  ctx: DemoCompetitionContext,
  competition: DemoCompetition,
  round: DemoRound,
  refs: RoundRefs,
): Promise<void> {
  if (!round.results) return;
  const universityOf = (key: string) => ctx.accounts.get(key)?.universityCode;
  const averages = entryAverages(competition, round, universityOf);
  const ranked = [...averages.entries()].sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  const publishedAt =
    round.results === "PUBLISHED" && round.resultsPublishAt
      ? resolveMoment(round.resultsPublishAt, ctx.now)
      : null;

  for (const entry of round.entries ?? []) {
    const teamId = need(refs.teamIds, entry.team, "đội");
    const averageScore = averages.get(entry.team) ?? null;
    const fields = {
      competitionId: refs.competitionId,
      status: round.results,
      outcome: entry.outcome ?? "ADVANCED",
      awardTitle: entry.awardTitle ?? null,
      averageScore: averageScore === null ? null : averageScore.toFixed(2),
      internalRank: ranked.findIndex(([key]) => key === entry.team) + 1,
      tieBreakNote: null,
      publicSummary: entry.publicSummary ?? null,
      councilComment: null,
      publishedAt,
    };
    await tx.competitionResult.upsert({
      where: { roundId_teamId: { roundId: refs.roundId, teamId } },
      update: fields,
      create: { ...fields, roundId: refs.roundId, teamId },
    });
  }
}

async function seedCompetition(
  tx: Tx,
  ctx: DemoCompetitionContext,
  competition: DemoCompetition,
  unitIds: ReadonlyMap<string, string>,
): Promise<void> {
  const fields = {
    organizerUnitId: need(unitIds, competition.organizerUnit, "đơn vị tổ chức"),
    title: competition.title,
    template: competition.template,
    status: competition.status,
    field: competition.field,
    registrationDeadline: resolveMoment(competition.registrationDeadline, ctx.now),
    minTeamSize: competition.minTeamSize,
    maxTeamSize: competition.maxTeamSize,
    minUniversities: competition.minUniversities,
    dropPrompt: competition.dropPrompt ?? null,
    dropPromptQuestions: [...(competition.dropPromptQuestions ?? [])],
    eligibilitySummary: competition.eligibilitySummary,
    prizeStructure: competition.prizeStructure,
    councilRequired: false,
    createdById: need(ctx.userIds, DEMO_ORGANIZER_KEY, "tài khoản BTC"),
  };
  const { id: competitionId } = await tx.competition.upsert({
    where: { slug: competition.slug },
    update: fields,
    create: { ...fields, slug: competition.slug },
    select: { id: true },
  });

  const criterionIds: string[] = [];
  for (const [index, criterion] of competition.rubric.entries()) {
    const row = await tx.rubricCriterion.upsert({
      where: {
        competitionId_tieBreakPriority: { competitionId, tieBreakPriority: index + 1 },
      },
      update: { name: criterion.name, description: criterion.description, displayOrder: index + 1 },
      create: {
        competitionId,
        name: criterion.name,
        description: criterion.description,
        tieBreakPriority: index + 1,
        displayOrder: index + 1,
      },
      select: { id: true },
    });
    criterionIds.push(row.id);
  }

  await seedInvitations(tx, ctx, competition, competitionId);
  const teamIds = await seedTeams(tx, ctx, competition, competitionId);

  for (const [index, round] of competition.rounds.entries()) {
    const roundFields = {
      name: round.name,
      status: round.status,
      opensAt: resolveMoment(round.opensAt, ctx.now),
      submissionDeadline: resolveMoment(round.submissionDeadline, ctx.now),
      judgingDeadline: resolveMoment(round.judgingDeadline, ctx.now),
      extensionCount: 0,
      mentoringEnabled: round.mentorSessionsPerTeam !== undefined,
      mentorSessionsPerTeam: round.mentorSessionsPerTeam ?? null,
      resultsPublishAt: round.resultsPublishAt
        ? resolveMoment(round.resultsPublishAt, ctx.now)
        : null,
      resultsPublishedAt:
        round.results === "PUBLISHED" && round.resultsPublishAt
          ? resolveMoment(round.resultsPublishAt, ctx.now)
          : null,
      // Bản xếp giải mẫu không lưu dấu điểm: BTC mở xem trước sẽ thấy cần xếp lại từ phiếu chấm.
      stagedScoringDigest: null,
    };
    const { id: roundId } = await tx.round.upsert({
      where: { competitionId_seq: { competitionId, seq: index + 1 } },
      update: roundFields,
      create: { ...roundFields, competitionId, seq: index + 1 },
      select: { id: true },
    });

    const refs: RoundRefs = { competitionId, roundId, teamIds, criterionIds };
    for (const entry of round.entries ?? []) {
      const submissionId = await seedSubmission(tx, ctx, competition, round, refs, entry);
      await seedJudging(tx, ctx, competition, round, refs, entry, submissionId);
    }
    await seedResults(tx, ctx, competition, round, refs);
  }
}

/** Seed đơn vị tổ chức, cuộc thi, vòng, tiêu chí, đội, bài nộp, phiếu chấm và kết quả mẫu. */
export async function seedDemoCompetitions(tx: Tx, ctx: DemoCompetitionContext): Promise<number> {
  const unitIds = await seedOrganizerUnits(tx, ctx);
  for (const competition of DEMO_COMPETITIONS) {
    await seedCompetition(tx, ctx, competition, unitIds);
  }
  return DEMO_COMPETITIONS.length;
}
