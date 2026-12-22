// T-023 — kiểm tra ràng buộc Tab 3 bằng PostgreSQL, không phụ thuộc seed.
import { afterAll, beforeAll, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "./testing";
import { createTestFactories } from "./testing/factories";

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase("it_t023");
}, 120_000);
afterAll(async () => {
  await db?.drop();
});

let seq = 0;
async function fixture() {
  const p = db.prisma;
  const n = ++seq;
  const f = createTestFactories(p, { namespace: "judging" + n });
  const university = await f.university();
  const owner = await f.user();
  const judge = await f.user();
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
  const competition = await p.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: "judging-" + n,
      title: "Cuộc thi " + n,
      template: "HACKATHON_48H",
      registrationDeadline: new Date("2027-01-01"),
      minTeamSize: 2,
      maxTeamSize: 4,
      createdById: owner.id,
    },
  });
  const competitionId = competition.id;
  const round = await p.round.create({
    data: {
      competitionId,
      seq: 1,
      name: "Chung kết",
      opensAt: new Date("2027-01-02"),
      submissionDeadline: new Date("2027-01-10"),
    },
  });
  const team = await p.team.create({ data: { competitionId, name: "Đội " + n, source: "DIRECT" } });
  const submission = await p.submission.create({ data: { roundId: round.id, teamId: team.id } });
  const assignment = {
    competitionId,
    roundId: round.id,
    submissionId: submission.id,
    judgeId: judge.id,
    assignedById: owner.id,
  };
  return { p, unit, owner, judge, competitionId, team, assignment };
}

it("lời mời chỉ có một đích đúng loại, đúng vai trò và thời điểm thu hồi", async () => {
  const { p, competitionId, owner, unit } = await fixture();
  const invite = {
    kind: "JUDGE",
    competitionId,
    invitedById: owner.id,
    email: "judge@example.org",
    tokenHash: "a".repeat(64),
  };
  for (const data of [
    { competitionId: null },
    { organizerUnitId: unit.id },
    { memberRole: "LEAD" },
    { kind: "ORGANIZER_MEMBER" },
    { kind: "COMPETITION_STAFF" },
    { kind: "COMPETITION_STAFF", memberRole: "LEAD", organizerUnitId: unit.id },
    { kind: "UNKNOWN" },
  ]) {
    await expect(p.invitation.create({ data: { ...invite, ...data } })).rejects.toThrow(
      "ck_invitations_target",
    );
  }
  const member = {
    ...invite,
    kind: "ORGANIZER_MEMBER",
    competitionId: null,
    organizerUnitId: unit.id,
  };
  await expect(p.invitation.create({ data: member })).rejects.toThrow("ck_invitations_target");
  await expect(p.invitation.create({ data: { ...member, memberRole: "ADMIN" } })).rejects.toThrow(
    "ck_invitations_member_role",
  );
  await expect(
    p.invitation.create({ data: { ...invite, email: "A@example.org" } }),
  ).rejects.toThrow("ck_invitations_email");
  for (const data of [{ status: "REVOKED" }, { revokedAt: new Date() }]) {
    await expect(p.invitation.create({ data: { ...invite, ...data } })).rejects.toThrow(
      "ck_invitations_revoked",
    );
  }
  const row = await p.invitation.create({ data: { ...member, memberRole: "COLLABORATOR" } });
  expect(row.id[14]).toBe("7");
  expect(row.status).toBe("PENDING");
  expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(7 * 86400000);
});

it("hai lời mời đồng thời chỉ tạo một PENDING, tách vai trò và cho phép mời lại sau REVOKED", async () => {
  const { p, competitionId, owner, judge } = await fixture();
  const invite = { kind: "JUDGE", competitionId, invitedById: owner.id, email: judge.email };
  const attempts = await Promise.allSettled(
    ["b", "c"].map((c) => p.invitation.create({ data: { ...invite, tokenHash: c.repeat(64) } })),
  );
  expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(attempts.find((r) => r.status === "rejected")?.reason).toMatchObject({ code: "P2002" });
  const first = await p.invitation.findFirstOrThrow({ where: invite });
  const accepted = {
    ...invite,
    status: "ACCEPTED",
    acceptedById: judge.id,
    acceptedAt: new Date(),
  };
  await p.invitation.update({ where: { id: first.id }, data: accepted });
  await expect(
    p.invitation.create({
      data: { ...accepted, email: "another@example.org", tokenHash: "d".repeat(64) },
    }),
  ).rejects.toMatchObject({ code: "P2002" });
  await p.invitation.create({ data: { ...accepted, kind: "MENTOR", tokenHash: "e".repeat(64) } });
  await p.invitation.update({
    where: { id: first.id },
    data: { status: "REVOKED", revokedAt: new Date() },
  });
  await p.invitation.create({ data: { ...accepted, tokenHash: "d".repeat(64) } });
  await p.user.delete({ where: { id: judge.id } });
  expect(await p.invitation.count({ where: { competitionId, acceptedById: null } })).toBe(3);
});

it("COI theo khoa không bắt buộc đội, COI và kết quả không được tham chiếu đội cuộc thi khác", async () => {
  const { p, competitionId, judge, team, assignment } = await fixture();
  const other = await fixture();
  const coi = { competitionId, judgeId: judge.id, kind: "SAME_FACULTY", reason: "Cùng khoa" };
  await expect(p.judgeConflict.create({ data: coi })).rejects.toThrow("ck_judge_conflicts_scope");
  await p.judgeConflict.create({ data: { ...coi, faculty: "Tin học" } });
  await expect(
    p.judgeConflict.create({ data: { ...coi, teamId: other.team.id } }),
  ).rejects.toMatchObject({ code: "P2003" });
  await expect(
    p.competitionResult.create({
      data: {
        competitionId,
        roundId: assignment.roundId,
        teamId: other.team.id,
        outcome: "ADVANCED",
      },
    }),
  ).rejects.toMatchObject({ code: "P2003" });
  await p.judgeConflict.create({ data: { ...coi, teamId: team.id } });
  await p.submission.delete({ where: { id: assignment.submissionId } });
  await p.team.delete({ where: { id: team.id } });
  expect(await p.judgeConflict.count({ where: { competitionId } })).toBe(1);
});

it("mỗi bài chỉ có một phân công đang hiệu lực cho mỗi giám khảo", async () => {
  const { p, assignment } = await fixture();
  const original = await p.judgeAssignment.create({ data: assignment });
  expect(original.status).toBe("ASSIGNED");
  const where = { id: original.id };
  await expect(
    p.judgeAssignment.update({ where, data: { replacedById: original.id } }),
  ).rejects.toThrow("ck_assignment_replacement");
  await expect(
    p.judgeAssignment.create({ data: { ...assignment, status: "LOCKED" } }),
  ).rejects.toMatchObject({ code: "P2002" });
  await p.judgeAssignment.update({ where, data: { status: "REPLACED" } });
  const next = await p.judgeAssignment.create({ data: assignment });
  await p.judgeAssignment.update({ where, data: { replacedById: next.id } });
  await p.judgeAssignment.delete({ where: { id: next.id } });
  expect((await p.judgeAssignment.findUniqueOrThrow({ where })).replacedById).toBeNull();
  await expect(
    p.submission.delete({ where: { id: assignment.submissionId } }),
  ).rejects.toMatchObject({ code: "P2003" });
});

it("điểm 1–10, khóa duy nhất, lý do mở khóa và chính sách xóa tiêu chí", async () => {
  const { p, assignment, competitionId } = await fixture();
  const { id: assignmentId } = await p.judgeAssignment.create({ data: assignment });
  const data = { assignmentId, submissionId: assignment.submissionId };
  const score = await p.score.create({ data });
  const where = { id: score.id };
  expect(score.status).toBe("DRAFT");
  await expect(p.score.create({ data })).rejects.toMatchObject({ code: "P2002" });
  await expect(p.score.update({ where, data: { status: "UNLOCKED" } })).rejects.toThrow(
    "ck_scores_unlock",
  );
  await p.score.update({ where, data: { status: "UNLOCKED", unlockReason: "Chấm lại" } });
  const criterion = await p.rubricCriterion.create({
    data: { competitionId, name: "Ý tưởng", tieBreakPriority: 1, displayOrder: 1 },
  });
  const key = { scoreId: score.id, criterionId: criterion.id };
  for (const value of [0, 11]) {
    await expect(p.scoreItem.create({ data: { ...key, value } })).rejects.toThrow(
      "ck_score_items_value",
    );
  }
  for (const average of [0.99, 10.01]) {
    await expect(p.score.update({ where, data: { average } })).rejects.toThrow("ck_scores_average");
  }
  for (const value of [1, 10]) {
    await p.score.update({ where, data: { average: value } });
    await p.scoreItem.upsert({
      where: { scoreId_criterionId: key },
      create: { ...key, value },
      update: { value },
    });
  }
  await expect(p.scoreItem.create({ data: { ...key, value: 5 } })).rejects.toMatchObject({
    code: "P2002",
  });
  await expect(p.rubricCriterion.delete({ where: { id: criterion.id } })).rejects.toMatchObject({
    code: "P2003",
  });
  await p.score.delete({ where });
  expect(await p.scoreItem.count({ where: key })).toBe(0);
});

it("kết quả bắt buộc khớp trạng thái công bố, giải thưởng, điểm và thứ hạng", async () => {
  const { p, assignment, team, competitionId } = await fixture();
  const data = { competitionId, teamId: team.id, roundId: assignment.roundId, outcome: "ADVANCED" };
  for (const [field, change] of [
    ["award", { outcome: "AWARDED" }],
    ["published", { publishedAt: new Date() }],
    ["published", { status: "PUBLISHED" }],
    ["rank", { internalRank: 0 }],
    ["average", { averageScore: 0.99 }],
    ["average", { averageScore: 10.01 }],
    ["choice", { postChoice: "INVALID" }],
    ["status", { status: "UNKNOWN" }],
    ["outcome", { outcome: "INVALID" }],
  ] as const) {
    await expect(p.competitionResult.create({ data: { ...data, ...change } })).rejects.toThrow(
      "ck_results_" + field,
    );
  }
  const result = await p.competitionResult.create({
    data: { ...data, internalRank: 1, averageScore: 1 },
  });
  expect(result).toMatchObject({ status: "STAGED", postChoice: "NONE", publishedAt: null });
  await p.competitionResult.update({
    where: { id: result.id },
    data: {
      status: "PUBLISHED",
      publishedAt: new Date(),
      outcome: "AWARDED",
      awardTitle: "Nhất",
      averageScore: 10,
    },
  });
  await expect(p.competitionResult.create({ data })).rejects.toMatchObject({ code: "P2002" });
});

it("audit yêu cầu lý do xem danh tính, hash duy nhất và Outbox giới hạn lượt thử", async () => {
  const { p, competitionId } = await fixture();
  const audit = { action: "IDENTITY_VIEWED", prevHash: "0".repeat(64), rowHash: "1".repeat(64) };
  await expect(p.auditLog.create({ data: audit })).rejects.toThrow("ck_audit_identity_reason");
  const row = await p.auditLog.create({ data: { ...audit, reason: "Đối chiếu khiếu nại" } });
  expect(row.id).toBeGreaterThan(0n);
  await expect(p.auditLog.create({ data: { ...audit, reason: "Trùng" } })).rejects.toMatchObject({
    code: "P2002",
  });
  const event = {
    aggregateType: "COMPETITION",
    aggregateId: competitionId,
    eventType: "NOTIFY",
    payload: {},
    idempotencyKey: "notify-" + competitionId,
  };
  for (const attempts of [-1, 11])
    await expect(p.outboxEvent.create({ data: { ...event, attempts } })).rejects.toThrow(
      "ck_outbox_attempts",
    );
  await expect(p.outboxEvent.create({ data: { ...event, status: "UNKNOWN" } })).rejects.toThrow(
    "ck_outbox_status",
  );
  const created = await p.outboxEvent.create({ data: event });
  expect(created).toMatchObject({ status: "PENDING", attempts: 0 });
  await p.outboxEvent.update({
    where: { id: created.id },
    data: { status: "FAILED", attempts: 10 },
  });
  await expect(p.outboxEvent.create({ data: event })).rejects.toMatchObject({ code: "P2002" });
});

it("hạn mặc định tính từ createdAt được truyền vào, tôn trọng hạn tùy chỉnh", async () => {
  const { p, competitionId, judge, owner } = await fixture();
  const createdAt = new Date("2024-02-27T13:30:00.000Z");
  const data = {
    kind: "MENTOR",
    competitionId,
    invitedById: owner.id,
    email: judge.email,
    createdAt,
  };
  const row = await p.invitation.create({ data: { ...data, tokenHash: "f".repeat(64) } });
  expect(row.expiresAt.toISOString()).toBe("2024-03-05T13:30:00.000Z");
  const expiresAt = new Date("2024-02-29T20:00:00Z");
  const custom = await p.invitation.create({
    data: { ...data, kind: "JUDGE", expiresAt, tokenHash: "2".repeat(64) },
  });
  expect(custom.expiresAt).toEqual(expiresAt);
});

it("bốn chỉ mục có điều kiện thuộc đúng schema tạm và lọc đúng trạng thái", async () => {
  const rows = await db.prisma.$queryRaw<{ indexname: string; indexdef: string }[]>`
 SELECT indexname,indexdef FROM pg_indexes WHERE schemaname=${db.schemaName}
 AND indexname IN ('ux_invitations_pending','ux_invitations_scope_accepted','ux_assignment_active','idx_outbox_poll')`;
  const defs = new Map(rows.map((r) => [r.indexname, r.indexdef]));
  expect(defs.get("ux_invitations_pending")).toMatch(/COALESCE.*lower.*WHERE.*PENDING/i);
  expect(defs.get("ux_invitations_scope_accepted")).toMatch(/WHERE.*ACCEPTED.*JUDGE.*MENTOR/);
  expect(defs.get("ux_assignment_active")).toMatch(/WHERE.*<>.*REPLACED/);
  expect(defs.get("idx_outbox_poll")).toMatch(/WHERE.*PENDING.*PROCESSING/);
});
