// T-065: công bố kết quả trên PostgreSQL thật. Lỗi được chèn bằng trigger ở TỪNG bảng mà công bố ghi,
// rồi so ảnh chụp của mọi bảng trước và sau.
import { CERTIFICATE_RENDER } from "@ud-nexus/core";
import { findProfileAchievements } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  findRoundScope,
  membersAtPublication,
  findScheduledRounds,
  publishDueRound,
  requestResultsPublish,
  type AuditWriter,
} from "./index";
import { finalizeRoundScoring } from "./testing";

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase("it_t065");
}, 120_000);
afterAll(async () => {
  await db?.drop();
});

const NOW = new Date("2027-01-10T10:00:00.000Z");
const PAST = new Date("2027-01-10T09:00:00.000Z");
const FUTURE = new Date("2027-01-10T12:00:00.000Z");
const LATER = new Date("2027-01-10T15:00:00.000Z");

let seq = 0;
async function fixture(options: { staged?: boolean } = {}) {
  const p = db.prisma;
  const n = ++seq;
  const f = createTestFactories(p, { namespace: "publish" + n });
  const university = await f.university();
  const owner = await f.user();
  const unit = await p.organizerUnit.create({
    data: {
      universityId: university.id,
      name: "Ban tổ chức " + n,
      unitType: "CLUB",
      contactUserId: owner.id,
      contactName: owner.fullName,
      contactEmail: owner.email,
    },
  });
  await p.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: owner.id, role: "LEAD" },
  });
  const competition = await p.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: "publish-" + n,
      title: "Cuộc thi " + n,
      template: "HACKATHON_48H",
      registrationDeadline: new Date("2027-01-01"),
      minTeamSize: 1,
      maxTeamSize: 4,
      createdById: owner.id,
    },
  });
  const round = await p.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Chung kết",
      opensAt: new Date("2027-01-02"),
      submissionDeadline: new Date("2027-01-09"),
    },
  });
  const outcomes = ["AWARDED", "ADVANCED", "ELIMINATED"] as const;
  const teams = [];
  for (const [index, outcome] of outcomes.entries()) {
    const team = await p.team.create({
      data: { competitionId: competition.id, name: `Đội ${n}-${index}`, source: "DIRECT" },
    });
    const leader = await f.user({ universityId: university.id });
    const member = await f.user({ universityId: university.id });
    const left = await f.user({ universityId: university.id });
    await p.teamMember.createMany({
      data: [
        {
          teamId: team.id,
          joinedAt: new Date("2027-01-02"),
          competitionId: competition.id,
          userId: leader.id,
          universityId: university.id,
          role: "LEADER",
        },
        {
          teamId: team.id,
          joinedAt: new Date("2027-01-02"),
          competitionId: competition.id,
          userId: member.id,
          universityId: university.id,
          role: "MEMBER",
        },
        {
          teamId: team.id,
          joinedAt: new Date("2027-01-02"),
          competitionId: competition.id,
          userId: left.id,
          universityId: university.id,
          role: "MEMBER",
          leftAt: new Date("2027-01-05"),
        },
      ],
    });
    if (options.staged !== false) {
      await p.submission.create({
        data: { teamId: team.id, roundId: round.id, status: "SUBMITTED" },
      });
      await p.competitionResult.create({
        data: {
          competitionId: competition.id,
          roundId: round.id,
          teamId: team.id,
          outcome,
          awardTitle: outcome === "AWARDED" ? "Giải Nhất" : null,
          averageScore: "8.50",
          internalRank: index + 1,
          councilComment: "Nhận xét riêng",
        },
      });
    }
    teams.push({ id: team.id, memberIds: [leader.id, member.id], leftId: left.id });
  }
  if (options.staged !== false) await finalizeRoundScoring(p, round.id, NOW);
  return {
    competitionId: competition.id,
    roundId: round.id,
    unitId: unit.id,
    ownerId: owner.id,
    teams,
  };
}

const actor = (roundId: string, extra: { publishAt?: Date | null; now?: Date } = {}) => ({
  roundId,
  actorRole: "LEAD",
  publishAt: extra.publishAt ?? null,
  now: extra.now ?? NOW,
});

async function request(
  fx: Awaited<ReturnType<typeof fixture>>,
  extra: { publishAt?: Date | null; now?: Date } = {},
  audit?: AuditWriter,
) {
  return requestResultsPublish(
    db.prisma,
    { ...actor(fx.roundId, extra), actorId: fx.ownerId },
    audit === undefined ? {} : { audit },
  );
}

const resultStatuses = (roundId: string) =>
  db.prisma.competitionResult.findMany({
    where: { roundId },
    select: { status: true, publishedAt: true },
  });

const outboxFor = (roundId: string) =>
  db.prisma.outboxEvent.findMany({
    where: { idempotencyKey: { startsWith: `notify:results-published:${roundId}:` } },
  });

/** Ảnh chụp mọi bảng trong schema tạm, để khẳng định "không bảng nào đổi". */
async function snapshot(): Promise<Record<string, string>> {
  const tables = await db.prisma.$queryRawUnsafe<{ tablename: string }[]>(
    `SELECT tablename FROM pg_tables WHERE schemaname = '${db.schemaName}' ORDER BY tablename`,
  );
  const result: Record<string, string> = {};
  for (const { tablename } of tables) {
    const rows = await db.prisma.$queryRawUnsafe<{ data: unknown }[]>(
      `SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text), '[]'::jsonb) AS data FROM "${db.schemaName}"."${tablename}" t`,
    );
    result[tablename] = JSON.stringify(rows[0]?.data);
  }
  return result;
}

async function withFailingTrigger<T>(
  table: string,
  event: "INSERT" | "UPDATE",
  run: () => Promise<T>,
  when = "TRUE",
): Promise<T> {
  const fn = `"${db.schemaName}"."fail_${table}"`;
  await db.prisma.$executeRawUnsafe(
    `CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF ${when} THEN RAISE EXCEPTION 'chèn lỗi giả lập tại ${table}'; END IF; RETURN NEW; END; $$`,
  );
  await db.prisma.$executeRawUnsafe(
    `CREATE TRIGGER fail_step BEFORE ${event} ON "${db.schemaName}"."${table}" FOR EACH ROW EXECUTE FUNCTION ${fn}()`,
  );
  try {
    return await run();
  } finally {
    await db.prisma.$executeRawUnsafe(`DROP TRIGGER fail_step ON "${db.schemaName}"."${table}"`);
    await db.prisma.$executeRawUnsafe(`DROP FUNCTION ${fn}()`);
  }
}

it.each([
  ["bị thu hồi", { revokedAt: NOW }],
  ["bị hạ xuống Cộng tác viên", { role: "COLLABORATOR" }],
])("giữ nháp khi quyền người đặt lịch đã %s", async (_label, data) => {
  const fx = await fixture();
  await request(fx, { publishAt: FUTURE });
  await db.prisma.organizerMember.update({
    where: { organizerUnitId_userId: { organizerUnitId: fx.unitId, userId: fx.ownerId } },
    data,
  });
  expect(await publishDueRound(db.prisma, { roundId: fx.roundId, now: LATER })).toEqual({
    status: "SCHEDULER_FORBIDDEN",
  });
  expect((await resultStatuses(fx.roundId)).every((row) => row.status === "STAGED")).toBe(true);
});
it("hủy lịch giữ nguyên dự thảo và Worker bỏ qua job cũ", async () => {
  const fx = await fixture();
  await request(fx, { publishAt: FUTURE });
  const result = await requestResultsPublish(db.prisma, {
    ...actor(fx.roundId),
    actorId: fx.ownerId,
    cancelSchedule: true,
  });
  expect(result).toEqual({ status: "CANCELLED", roundId: fx.roundId });
  expect(await publishDueRound(db.prisma, { roundId: fx.roundId, now: LATER })).toEqual({
    status: "NOT_SCHEDULED",
  });
  expect((await resultStatuses(fx.roundId)).every((row) => row.status === "STAGED")).toBe(true);
});

describe("công bố ngay", () => {
  it.each([true, false])(
    "chỉ kết thúc cuộc thi tại vòng cuối (còn vòng sau: %s)",
    async (later) => {
      const fx = await fixture();
      const where = { id: fx.competitionId };
      await db.prisma.competition.update({ where, data: { status: "RESULTS_STAGED" } });
      if (later) {
        await db.prisma.round.create({
          data: {
            competitionId: fx.competitionId,
            seq: 3,
            name: "Vòng sau",
            opensAt: FUTURE,
            submissionDeadline: LATER,
          },
        });
      }
      await request(fx);
      expect(await db.prisma.competition.findUniqueOrThrow({ where })).toMatchObject({
        status: later ? "RESULTS_STAGED" : "RESULTS_PUBLISHED",
      });
    },
  );

  it("chuyển cả Lớp 1 và Lớp 2, ghi mốc vòng, audit và một thông báo mỗi đội", async () => {
    const fx = await fixture();

    const result = await request(fx);

    expect(result).toMatchObject({ status: "PUBLISHED", resultCount: 3 });
    expect((await resultStatuses(fx.roundId)).every((r) => r.status === "PUBLISHED")).toBe(true);
    const round = await db.prisma.round.findUniqueOrThrow({ where: { id: fx.roundId } });
    expect(round.resultsPublishedAt).toEqual(NOW);
    const audits = await db.prisma.auditLog.findMany({ where: { targetId: fx.roundId } });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: "RESULTS_PUBLISHED", actorId: fx.ownerId });
    expect(audits[0]?.afterData).toMatchObject({
      resultCount: 3,
      outcomes: { AWARDED: 1, ADVANCED: 1, ELIMINATED: 1 },
    });
    const eliminated = await db.prisma.competitionResult.findFirstOrThrow({
      where: { roundId: fx.roundId, outcome: "ELIMINATED" },
    });
    expect(eliminated.postChoice).toBe("NONE");
    expect(await db.prisma.feedPost.count({ where: { competitionId: fx.competitionId } })).toBe(0);
    const events = await outboxFor(fx.roundId);
    expect(events).toHaveLength(3);
    const recipients = events.flatMap(
      (e) => (e.payload as { recipientIds: string[] }).recipientIds,
    );
    expect(new Set(recipients)).toEqual(new Set(fx.teams.flatMap((t) => t.memberIds)));
    expect(recipients).not.toContain(fx.teams[0]?.leftId);

    // Chỉ kết quả đạt giải có yêu cầu kết xuất chứng nhận (N10, T-118).
    const awarded = await db.prisma.competitionResult.findFirstOrThrow({
      where: { roundId: fx.roundId, outcome: "AWARDED" },
    });
    const certificates = await db.prisma.outboxEvent.findMany({
      where: { eventType: CERTIFICATE_RENDER },
    });
    expect(certificates.filter((event) => event.aggregateId === awarded.id)).toHaveLength(1);
    expect(certificates.map((event) => event.aggregateId)).not.toContain(eliminated.id);
  });

  it("giữ người nhận tại thời điểm công bố sau khi thành viên rời đội", async () => {
    const fx = await fixture();
    const team = fx.teams[0]!;
    const achievements = () => findProfileAchievements(db.prisma, team.memberIds[0]!);
    expect(await achievements()).toEqual([]);
    await request(fx);
    await db.prisma.teamMember.updateMany({
      where: { teamId: team.id, leftAt: null },
      data: { leftAt: LATER },
    });
    expect(await achievements()).toEqual([
      expect.objectContaining({ outcome: "AWARDED", awardTitle: "Giải Nhất" }),
    ]);
    expect(await findProfileAchievements(db.prisma, team.leftId)).toEqual([]);
    expect(await findProfileAchievements(db.prisma, fx.teams[2]!.memberIds[0]!)).toEqual([]);
    const members = await membersAtPublication(db.prisma, fx.competitionId, [team.id], NOW);
    expect(members.map((m) => m.userId)).toEqual([...team.memberIds].sort());
    expect(await membersAtPublication(db.prisma, fx.competitionId, [team.id], LATER)).toEqual([]);
  });

  it("chặn dự thảo dư ở cả công bố ngay và hẹn giờ", async () => {
    const fx = await fixture();
    // Bài quay về DRAFT nên đội không còn trong tập phải chấm nhưng dự thảo của đội vẫn còn.
    await db.prisma.submission.updateMany({
      where: { roundId: fx.roundId, teamId: fx.teams[0]!.id },
      data: { status: "DRAFT" },
    });
    const before = await snapshot();
    await expect(request(fx)).rejects.toMatchObject({ errorCode: "CONFLICT" });
    await expect(request(fx, { publishAt: FUTURE })).rejects.toMatchObject({
      errorCode: "CONFLICT",
    });
    expect(await snapshot()).toEqual(before);
  });

  it("hủy lịch thiếu người đặt, không tự dùng quyền người tạo cuộc thi", async () => {
    const fx = await fixture();
    await db.prisma.round.update({ where: { id: fx.roundId }, data: { resultsPublishAt: PAST } });
    expect(await publishDueRound(db.prisma, { roundId: fx.roundId, now: NOW })).toMatchObject({
      status: "SCHEDULER_FORBIDDEN",
    });
    expect((await resultStatuses(fx.roundId)).every((row) => row.status === "STAGED")).toBe(true);
  });

  it("hủy một lần khi dự thảo đã bị xóa trước giờ hẹn", async () => {
    const fx = await fixture();
    await request(fx, { publishAt: FUTURE });
    await db.prisma.competitionResult.deleteMany({ where: { roundId: fx.roundId } });
    const due = () => publishDueRound(db.prisma, { roundId: fx.roundId, now: LATER });
    expect(await due()).toMatchObject({ status: "NOTHING_STAGED" });
    expect(await due()).toMatchObject({ status: "NOT_SCHEDULED" });
    expect(
      await db.prisma.auditLog.count({
        where: { targetId: fx.roundId, action: "RESULTS_DRAFT_MISSING" },
      }),
    ).toBe(1);
  });

  it("thiếu một dự thảo chặn công bố và đặt lịch; job đã hẹn hủy lịch, báo BTC, giữ STAGED", async () => {
    const fx = await fixture();
    const teamId = fx.teams[0]!.id;
    const roundId = fx.roundId;
    await db.prisma.submission.updateMany({
      where: { teamId, roundId },
      data: { status: "UNDER_REVIEW" },
    });
    await request(fx, { publishAt: FUTURE });
    await db.prisma.competitionResult.deleteMany({ where: { roundId, teamId } });
    const before = await snapshot();
    await expect(request(fx)).rejects.toMatchObject({ errorCode: "CONFLICT" });
    await expect(request(fx, { publishAt: LATER })).rejects.toMatchObject({
      errorCode: "CONFLICT",
    });
    expect(await snapshot()).toEqual(before);
    expect(await publishDueRound(db.prisma, { roundId, now: LATER })).toEqual({
      status: "NOTHING_STAGED",
    });
    expect(await publishDueRound(db.prisma, { roundId, now: LATER })).toEqual({
      status: "NOT_SCHEDULED",
    });
    expect((await resultStatuses(roundId)).every((row) => row.status === "STAGED")).toBe(true);
    expect(
      await db.prisma.round.findUniqueOrThrow({
        where: { id: roundId },
        select: { resultsPublishAt: true, resultsPublishedAt: true },
      }),
    ).toEqual({ resultsPublishAt: null, resultsPublishedAt: null });
    expect(
      await db.prisma.auditLog.count({
        where: { targetId: roundId, action: "RESULTS_DRAFT_MISSING" },
      }),
    ).toBe(1);
    expect(
      await db.prisma.outboxEvent.count({
        where: { aggregateId: roundId, idempotencyKey: { contains: "RESULTS_DRAFT_MISSING" } },
      }),
    ).toBe(1);
  });

  it("từ chối lần hai bằng RESULTS_ALREADY_PUBLISHED và không đổi gì", async () => {
    const fx = await fixture();
    await request(fx);
    const before = await snapshot();

    await expect(request(fx, { now: new Date(NOW.getTime() + 60_000) })).rejects.toMatchObject({
      errorCode: "RESULTS_ALREADY_PUBLISHED",
    });

    expect(await snapshot()).toEqual(before);
  });

  it("CONFLICT khi chưa có dự thảo, NOT_FOUND khi vòng không tồn tại", async () => {
    const empty = await fixture({ staged: false });
    const before = await snapshot();

    await expect(request(empty)).rejects.toMatchObject({ errorCode: "CONFLICT" });
    await expect(
      requestResultsPublish(db.prisma, {
        ...actor("01940000-0000-7000-8000-00000000ffff"),
        actorId: empty.ownerId,
      }),
    ).rejects.toMatchObject({ errorCode: "NOT_FOUND" });

    expect(await snapshot()).toEqual(before);
  });

  it("không đụng kết quả của vòng khác", async () => {
    const a = await fixture();
    const b = await fixture();

    await request(a);

    expect((await resultStatuses(b.roundId)).every((r) => r.status === "STAGED")).toBe(true);
    const other = await db.prisma.round.findUniqueOrThrow({ where: { id: b.roundId } });
    expect(other.resultsPublishedAt).toBeNull();
  });

  it("findRoundScope trả đơn vị chủ quản lấy từ CSDL", async () => {
    const fx = await fixture();
    expect(await findRoundScope(db.prisma, fx.roundId)).toEqual({
      roundId: fx.roundId,
      competitionId: fx.competitionId,
      organizerUnitId: fx.unitId,
    });
    expect(await findRoundScope(db.prisma, "01940000-0000-7000-8000-00000000ffff")).toBeNull();
  });
});

describe("hẹn giờ", () => {
  it("ghi giờ hẹn, giữ STAGED và không phát thông báo", async () => {
    const fx = await fixture();

    const result = await request(fx, { publishAt: FUTURE });

    expect(result).toEqual({ status: "SCHEDULED", roundId: fx.roundId, publishAt: FUTURE });
    expect((await resultStatuses(fx.roundId)).every((r) => r.status === "STAGED")).toBe(true);
    const round = await db.prisma.round.findUniqueOrThrow({ where: { id: fx.roundId } });
    expect(round).toMatchObject({ resultsPublishAt: FUTURE, resultsPublishedAt: null });
    expect(await outboxFor(fx.roundId)).toHaveLength(0);
    expect(await findScheduledRounds(db.prisma, LATER, 10)).toContainEqual({
      roundId: fx.roundId,
      publishAt: FUTURE,
    });
  });

  it("đổi giờ hẹn chỉ đổi vòng đó; giờ không ở tương lai là VALIDATION_ERROR", async () => {
    const fx = await fixture();
    const other = await fixture();
    await request(other, { publishAt: FUTURE });
    await request(fx, { publishAt: FUTURE });

    await request(fx, { publishAt: LATER });

    const rounds = await db.prisma.round.findMany({
      where: { id: { in: [fx.roundId, other.roundId] } },
      select: { id: true, resultsPublishAt: true },
    });
    expect(rounds.find((r) => r.id === fx.roundId)?.resultsPublishAt).toEqual(LATER);
    expect(rounds.find((r) => r.id === other.roundId)?.resultsPublishAt).toEqual(FUTURE);
    await expect(request(fx, { publishAt: PAST })).rejects.toMatchObject({
      errorCode: "VALIDATION_ERROR",
    });
  });

  it("Worker: chưa tới giờ thì không lộ, tới giờ thì công bố đúng một lần", async () => {
    const fx = await fixture();
    await request(fx, { publishAt: FUTURE });

    expect(await publishDueRound(db.prisma, { roundId: fx.roundId, now: NOW })).toEqual({
      status: "NOT_DUE",
      runAt: FUTURE,
    });
    expect((await resultStatuses(fx.roundId)).every((r) => r.status === "STAGED")).toBe(true);

    const due = await publishDueRound(db.prisma, { roundId: fx.roundId, now: FUTURE });
    expect(due).toMatchObject({ status: "PUBLISHED", resultCount: 3 });
    const before = await snapshot();
    expect(await publishDueRound(db.prisma, { roundId: fx.roundId, now: LATER })).toEqual({
      status: "ALREADY_PUBLISHED",
    });
    expect(await snapshot()).toEqual(before);

    const audits = await db.prisma.auditLog.findMany({ where: { targetId: fx.roundId } });
    expect(audits.map((a) => a.action).sort()).toEqual([
      "RESULTS_PUBLISHED",
      "RESULTS_PUBLISH_SCHEDULED",
    ]);
    expect(audits.find((a) => a.action === "RESULTS_PUBLISHED")).toMatchObject({
      actorId: fx.ownerId,
      actorRole: "SYSTEM",
    });
    expect(await outboxFor(fx.roundId)).toHaveLength(3);
  });

  it("Worker: job cũ sau khi đổi giờ muộn hơn bị hoãn, giờ bị hủy thì bỏ qua", async () => {
    const fx = await fixture();
    await request(fx, { publishAt: FUTURE });
    await request(fx, { publishAt: LATER });

    expect(await publishDueRound(db.prisma, { roundId: fx.roundId, now: FUTURE })).toEqual({
      status: "NOT_DUE",
      runAt: LATER,
    });

    await db.prisma.round.update({ where: { id: fx.roundId }, data: { resultsPublishAt: null } });
    expect(await publishDueRound(db.prisma, { roundId: fx.roundId, now: LATER })).toEqual({
      status: "NOT_SCHEDULED",
    });
    expect((await resultStatuses(fx.roundId)).every((r) => r.status === "STAGED")).toBe(true);
  });

  it("công bố ngay khi đang hẹn thì job hẹn sau đó chỉ bỏ qua", async () => {
    const fx = await fixture();
    await request(fx, { publishAt: FUTURE });
    await request(fx, { now: NOW });
    const before = await snapshot();

    expect(await publishDueRound(db.prisma, { roundId: fx.roundId, now: FUTURE })).toEqual({
      status: "ALREADY_PUBLISHED",
    });

    expect(await snapshot()).toEqual(before);
    expect(await findScheduledRounds(db.prisma, LATER, 100)).not.toContainEqual(
      expect.objectContaining({ roundId: fx.roundId }),
    );
  });
});

/** Giả lập API-100 mở khóa một bảng điểm của vòng, rồi khóa lại (đổi `lockedAt` như giám khảo khóa lần nữa). */
async function unlockOneScore(fx: Awaited<ReturnType<typeof fixture>>) {
  const score = await db.prisma.score.findFirstOrThrow({
    where: { submission: { roundId: fx.roundId } },
    select: { id: true, assignmentId: true },
  });
  await db.prisma.score.update({
    where: { id: score.id },
    data: { status: "UNLOCKED", unlockedById: fx.ownerId, unlockReason: "Chấm lại" },
  });
  await db.prisma.judgeAssignment.update({
    where: { id: score.assignmentId },
    data: { status: "IN_PROGRESS" },
  });
  return async () => {
    await db.prisma.score.update({
      where: { id: score.id },
      data: { status: "LOCKED", lockedAt: LATER },
    });
    await db.prisma.judgeAssignment.update({
      where: { id: score.assignmentId },
      data: { status: "LOCKED" },
    });
  };
}

describe("chưa chốt điểm thì không công bố (quyết định ở #304)", () => {
  it("mở khóa điểm sau khi lưu dự thảo: công bố ngay và hẹn giờ trả SCORES_NOT_FINALIZED, không ghi gì", async () => {
    const fx = await fixture();
    await unlockOneScore(fx);
    const before = await snapshot();
    await expect(request(fx)).rejects.toMatchObject({ errorCode: "SCORES_NOT_FINALIZED" });
    await expect(request(fx, { publishAt: FUTURE })).rejects.toMatchObject({
      errorCode: "SCORES_NOT_FINALIZED",
    });
    expect(await snapshot()).toEqual(before);
  });

  it("đã hẹn giờ rồi mới mở khóa điểm: Worker hủy lịch, giữ STAGED, ghi audit và báo BTC một lần", async () => {
    const fx = await fixture();
    await request(fx, { publishAt: FUTURE });
    await unlockOneScore(fx);
    const due = () => publishDueRound(db.prisma, { roundId: fx.roundId, now: LATER });
    expect(await due()).toEqual({ status: "SCORES_NOT_FINALIZED" });
    expect(await due()).toEqual({ status: "NOT_SCHEDULED" });
    expect((await resultStatuses(fx.roundId)).every((row) => row.status === "STAGED")).toBe(true);
    expect(
      await db.prisma.round.findUniqueOrThrow({
        where: { id: fx.roundId },
        select: { resultsPublishAt: true },
      }),
    ).toEqual({ resultsPublishAt: null });
    expect(
      await db.prisma.auditLog.count({
        where: { targetId: fx.roundId, action: "RESULTS_SCORES_NOT_FINALIZED" },
      }),
    ).toBe(1);
    const notices = await db.prisma.outboxEvent.findMany({
      where: {
        aggregateId: fx.roundId,
        idempotencyKey: { contains: "RESULTS_SCORES_NOT_FINALIZED" },
      },
    });
    expect(notices).toHaveLength(1);
    expect(JSON.stringify(notices[0]!.payload)).toContain(fx.ownerId);
    expect(await outboxFor(fx.roundId)).toHaveLength(0);
  });

  it("khóa lại điểm vẫn chặn khi dự thảo cũ; lưu lại dự thảo thì công bố được", async () => {
    const fx = await fixture();
    const relock = await unlockOneScore(fx);
    await relock();
    await expect(request(fx)).rejects.toMatchObject({ errorCode: "SCORES_NOT_FINALIZED" });
    await finalizeRoundScoring(db.prisma, fx.roundId, NOW);
    expect(await request(fx)).toMatchObject({ status: "PUBLISHED", resultCount: 3 });
  });
});

describe("đồng thời", () => {
  it("nhiều yêu cầu và job cùng lúc chỉ chuyển trạng thái một lần", async () => {
    const fx = await fixture();
    await request(fx, { publishAt: FUTURE });

    const settled = await Promise.allSettled([
      request(fx),
      request(fx),
      publishDueRound(db.prisma, { roundId: fx.roundId, now: LATER }),
      publishDueRound(db.prisma, { roundId: fx.roundId, now: LATER }),
      publishDueRound(db.prisma, { roundId: fx.roundId, now: LATER }),
    ]);

    const published = settled.filter(
      (s) => s.status === "fulfilled" && (s.value as { status: string }).status === "PUBLISHED",
    );
    expect(published).toHaveLength(1);
    for (const s of settled) {
      if (s.status === "rejected") {
        expect(s.reason).toMatchObject({ errorCode: "RESULTS_ALREADY_PUBLISHED" });
      }
    }
    expect(await db.prisma.auditLog.count({ where: { targetId: fx.roundId } })).toBe(2);
    expect(await outboxFor(fx.roundId)).toHaveLength(3);
  });
});

describe("chuỗi băm audit", () => {
  it("công bố song song nhiều vòng vẫn giữ chuỗi băm tuyến tính (dùng chung khóa của appendAuditLog)", async () => {
    const fixtures = await Promise.all([fixture(), fixture(), fixture(), fixture()]);

    await Promise.all(fixtures.map((fx) => request(fx)));

    const rows = await db.prisma.auditLog.findMany({ orderBy: { id: "asc" } });
    expect(rows.length).toBeGreaterThanOrEqual(4);
    rows.forEach((row, index) => {
      if (index > 0) expect(row.prevHash).toBe(rows[index - 1]?.rowHash);
    });
  });
});

describe("rollback khi lỗi ở từng bước ghi (QT10)", () => {
  const steps = [
    { name: "kết quả (Lớp 1, Lớp 2)", table: "competition_results", event: "UPDATE" },
    { name: "mốc của vòng", table: "rounds", event: "UPDATE" },
    { name: "audit", table: "audit_logs", event: "INSERT" },
    { name: "Outbox thông báo", table: "outbox_events", event: "INSERT" },
  ] as const;

  it.each(steps)("lỗi ở bước $name hoàn tác mọi bảng và giữ STAGED", async ({ table, event }) => {
    const fx = await fixture();
    const before = await snapshot();

    await expect(withFailingTrigger(table, event, () => request(fx))).rejects.toThrow(
      `chèn lỗi giả lập tại ${table}`,
    );

    expect(await snapshot()).toEqual(before);
    expect((await resultStatuses(fx.roundId)).every((r) => r.status === "STAGED")).toBe(true);
    // Hết lỗi thì công bố lại thành công, không còn dấu vết nửa vời.
    expect(await request(fx)).toMatchObject({ status: "PUBLISHED" });
  });

  it("lỗi ở sự kiện Outbox thứ hai hoàn tác cả sự kiện thứ nhất", async () => {
    const fx = await fixture();
    const before = await snapshot();

    await expect(
      withFailingTrigger(
        "outbox_events",
        "INSERT",
        () => request(fx),
        `(SELECT count(*) FROM "${db.schemaName}"."outbox_events") >= 1`,
      ),
    ).rejects.toThrow();

    expect(await snapshot()).toEqual(before);
  });

  it("lỗi ở bộ ghi audit tiêm vào (điểm nối T-028) hoàn tác cả hẹn giờ lẫn công bố", async () => {
    const fx = await fixture();
    const failing: AuditWriter = () => Promise.reject(new Error("audit hỏng"));
    const before = await snapshot();

    await expect(request(fx, {}, failing)).rejects.toThrow("audit hỏng");
    await expect(request(fx, { publishAt: FUTURE }, failing)).rejects.toThrow("audit hỏng");

    expect(await snapshot()).toEqual(before);
  });

  it("Worker: lỗi ghi giữa chừng hoàn tác, lần chạy lại sau đó công bố đủ", async () => {
    const fx = await fixture();
    await request(fx, { publishAt: FUTURE });
    const before = await snapshot();

    await expect(
      withFailingTrigger("outbox_events", "INSERT", () =>
        publishDueRound(db.prisma, { roundId: fx.roundId, now: LATER }),
      ),
    ).rejects.toThrow();
    expect(await snapshot()).toEqual(before);

    expect(await publishDueRound(db.prisma, { roundId: fx.roundId, now: LATER })).toMatchObject({
      status: "PUBLISHED",
    });
    expect(await outboxFor(fx.roundId)).toHaveLength(3);
  });
});
