// Job Phiên ghép đội (T-068) trên PostgreSQL thật: chuyển trạng thái, ghép phòng theo
// 06-phien-ghep-doi-test-cases.md (TC-03, TC-06, TC-07, TC-08), cờ ưu tiên đợt sau, chạy lại an toàn.
// Quét bù cần thêm Redis (hàng đợi BullMQ thật, tiền tố riêng cho mỗi lần chạy).
import { randomUUID } from "node:crypto";

import { CONSENT_POLICY_VERSION, readRedisUrl } from "@ud-nexus/core";
import { findDropRoomMembership, findDropRoomSnapshot, type PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { Queue } from "bullmq";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { JobContext } from "../job-registry";
import { SCHEDULED_QUEUE } from "../job-runtime";
import type { Logger } from "../logger";

import {
  CHOICE_MS,
  COLLECTING_MS,
  DISCUSSION_MS,
  createDropSessionJobs,
  matchJobId,
  openJobId,
  SWEEP_EVERY_MS,
} from "./session-jobs";

const SEED = 42n;
const STARTS_AT = new Date("2026-12-20T13:00:00.000Z");
/** Phiên bản điều khoản trước bản hiện hành, dùng cho ca chấp thuận đã cũ (QT12). */
const OLD_POLICY_VERSION = "2025.12";
const MATCH_TIME = new Date(STARTS_AT.getTime() + COLLECTING_MS);
const silentLogger: Logger = { info: () => {}, error: () => {} };

let db: TestDatabase;
let prisma: PrismaClient;
let competitionId: string;
const uni: Record<"DUT" | "DUE" | "VKU", string> = { DUT: "", DUE: "", VKU: "" };
let clock = STARTS_AT;
let counter = 0;

class Postponed extends Error {
  constructor(readonly runAt: Date) {
    super("postponed");
  }
}

const context: JobContext = {
  jobId: "test",
  attemptsMade: 0,
  postpone: (runAt) => Promise.reject(new Postponed(runAt)),
};

function jobs() {
  return createDropSessionJobs({
    prisma: () => prisma,
    queue: () => {
      throw new Error("Test này không dùng hàng đợi");
    },
    logger: silentLogger,
    now: () => clock,
    newSeed: () => SEED,
  });
}

function job(name: string) {
  const found = jobs().jobs.find((definition) => definition.name === name);
  if (found === undefined) throw new Error(`Không có job ${name}`);
  return (sessionId: string) => found.handle({ sessionId }, context);
}
const runOpen = job("drop-session-open");
const runMatch = job("drop-session-match");

beforeAll(async () => {
  db = await createTestDatabase("it_t068");
  prisma = db.prisma;
  for (const code of ["DUT", "DUE", "VKU"] as const) {
    uni[code] = (await prisma.university.create({ data: { code, name: `Trường ${code}` } })).id;
  }
  const creator = await createUser("DUT");
  const unit = await prisma.organizerUnit.create({
    data: {
      universityId: uni.DUT,
      name: "CLB Khởi nghiệp",
      unitType: "CLUB",
      contactUserId: creator,
      contactName: "Đại diện",
      contactEmail: "clb@udn.vn",
    },
  });
  competitionId = (
    await prisma.competition.create({
      data: {
        organizerUnitId: unit.id,
        slug: "khoi-nghiep-xanh",
        title: "Khởi nghiệp Xanh",
        template: "HACKATHON_48H",
        status: "PUBLISHED",
        registrationDeadline: new Date("2027-01-01T12:00:00Z"),
        minTeamSize: 2,
        maxTeamSize: 4,
        createdById: creator,
      },
    })
  ).id;
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

beforeEach(async () => {
  clock = MATCH_TIME;
  await prisma.competition.update({ where: { id: competitionId }, data: { status: "PUBLISHED" } });
});

async function createUser(
  university: keyof typeof uni,
  { chatConsent = true }: { chatConsent?: boolean } = {},
) {
  counter += 1;
  const user = await prisma.user.create({
    data: {
      email: `u${counter}@example.com`,
      fullName: `Người dùng ${counter}`,
      authProvider: "GOOGLE",
      providerSubject: `sub-${counter}`,
      verificationStatus: "DOMAIN_VERIFIED",
      universityId: uni[university],
    },
  });
  if (chatConsent) await grantChatConsent(user.id);
  return user.id;
}

async function grantChatConsent(
  userId: string,
  {
    policyVersion = CONSENT_POLICY_VERSION,
    withdrawnAt = null,
  }: { policyVersion?: string; withdrawnAt?: Date | null } = {},
) {
  await prisma.consentRecord.create({
    data: { userId, purpose: "CHAT_HISTORY", policyVersion, grantedAt: STARTS_AT, withdrawnAt },
  });
}

async function createSession(status = "COLLECTING", startsAt = STARTS_AT) {
  counter += 1;
  const session = await prisma.dropSession.create({
    data: {
      competitionId,
      startsAt: new Date(startsAt.getTime() + counter * 1000),
      status,
      promptSnapshot: "Thiết kế giải pháp giảm rác thải nhựa trong ký túc xá.",
    },
  });
  // Mốc bắt đầu lệch vài giây cho khóa UNIQUE; đặt đồng hồ theo mốc thật của phiên.
  clock = new Date(session.startsAt.getTime() + COLLECTING_MS);
  return session.id;
}

interface RegistrationInput {
  readonly userId: string;
  readonly university: keyof typeof uni;
  readonly axis: string;
  readonly secondaryAxis?: string;
  readonly hasPriority?: boolean;
  readonly confirmed?: boolean;
  readonly teamId?: string;
}

async function register(sessionId: string, input: RegistrationInput) {
  counter += 1;
  return (
    await prisma.dropRegistration.create({
      data: {
        sessionId,
        userId: input.userId,
        kind: input.teamId === undefined ? "INDIVIDUAL" : "TEAM",
        teamId: input.teamId ?? null,
        universityId: uni[input.university],
        statement: "Nhận định đủ dài để qua Cổng lọc của phiên ghép đội thử nghiệm.",
        primaryAxis: input.axis,
        secondaryAxis: input.secondaryAxis ?? null,
        filterStatus: "ACCEPTED",
        confirmedAt: input.confirmed === false ? null : STARTS_AT,
        hasPriority: input.hasPriority ?? false,
        createdAt: new Date(STARTS_AT.getTime() + counter),
      },
    })
  ).id;
}

async function sessionState(sessionId: string) {
  return prisma.dropSession.findUniqueOrThrow({
    where: { id: sessionId },
    select: { status: true, randomSeed: true, matchedAt: true, postponedReason: true },
  });
}

async function roomsOf(sessionId: string) {
  return prisma.dropRoom.findMany({
    where: { sessionId },
    include: { participants: { orderBy: { userId: "asc" } } },
    orderBy: { createdAt: "asc" },
  });
}

describe("drop-session-open: SCHEDULED → COLLECTING", () => {
  it("đến giờ bắt đầu thì chuyển COLLECTING", async () => {
    const sessionId = await createSession("SCHEDULED");
    clock = (await prisma.dropSession.findUniqueOrThrow({ where: { id: sessionId } })).startsAt;

    await runOpen(sessionId);

    expect((await sessionState(sessionId)).status).toBe("COLLECTING");
  });

  it("chờ cập nhật snapshot trong transaction trước khi mở phiên", async () => {
    const sessionId = await createSession("SCHEDULED");
    clock = (await prisma.dropSession.findUniqueOrThrow({ where: { id: sessionId } })).startsAt;
    let signalLocked!: () => void;
    let release!: () => void;
    const locked = new Promise<void>((resolve) => {
      signalLocked = resolve;
    });
    const proceed = new Promise<void>((resolve) => {
      release = resolve;
    });
    const patch = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM drop_sessions WHERE id = ${sessionId}::uuid FOR UPDATE`;
      signalLocked();
      await proceed;
      await tx.dropSession.update({ where: { id: sessionId }, data: { promptSnapshot: "Đề mới" } });
    });
    await locked;
    const opening = runOpen(sessionId);
    release();
    await Promise.all([patch, opening]);
    const session = await prisma.dropSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe("COLLECTING");
    expect(session.promptSnapshot).toBe("Đề mới");
  });

  it("BTC dời giờ muộn hơn thì dời job tới mốc mới, chưa đổi trạng thái", async () => {
    const sessionId = await createSession("SCHEDULED");
    const { startsAt } = await prisma.dropSession.findUniqueOrThrow({ where: { id: sessionId } });
    clock = new Date(startsAt.getTime() - 60_000);

    await expect(runOpen(sessionId)).rejects.toEqual(new Postponed(startsAt));
    expect((await sessionState(sessionId)).status).toBe("SCHEDULED");
  });

  it("giữ phiên lịch của cuộc thi DRAFT ở SCHEDULED và hẹn kiểm tra lại sau publish", async () => {
    const sessionId = await createSession("SCHEDULED");
    const session = await prisma.dropSession.findUniqueOrThrow({ where: { id: sessionId } });
    clock = session.startsAt;
    await prisma.competition.update({ where: { id: competitionId }, data: { status: "DRAFT" } });

    await expect(runOpen(sessionId)).rejects.toEqual(
      new Postponed(new Date(clock.getTime() + SWEEP_EVERY_MS)),
    );
    expect((await sessionState(sessionId)).status).toBe("SCHEDULED");
  });

  it("phiên đã qua COLLECTING thì bỏ qua", async () => {
    const sessionId = await createSession("DISCUSSING");

    await runOpen(sessionId);

    expect((await sessionState(sessionId)).status).toBe("DISCUSSING");
  });
});

describe("drop-session-match", () => {
  it("không ghép phiên lịch khi cuộc thi còn DRAFT", async () => {
    const sessionId = await createSession("SCHEDULED");
    await prisma.competition.update({ where: { id: competitionId }, data: { status: "DRAFT" } });

    await expect(runMatch(sessionId)).rejects.toEqual(
      new Postponed(new Date(clock.getTime() + SWEEP_EVERY_MS)),
    );
    expect((await sessionState(sessionId)).status).toBe("SCHEDULED");
  });

  it("phiên thử giữ mốc thảo luận và chọn khi Worker chạy muộn", async () => {
    const sessionId = await createSession();
    await prisma.dropSession.update({ where: { id: sessionId }, data: { isTrial: true } });
    await register(sessionId, {
      userId: await createUser("DUT"),
      university: "DUT",
      axis: "TECH_DATA",
    });
    await register(sessionId, {
      userId: await createUser("DUE"),
      university: "DUE",
      axis: "BUSINESS_MODEL",
    });
    const discussionStart = clock.getTime() + 30_000;
    clock = new Date(discussionStart + 1_000);
    await runMatch(sessionId);
    expect((await roomsOf(sessionId))[0]).toMatchObject({
      discussionEndsAt: new Date(discussionStart + DISCUSSION_MS),
      choiceEndsAt: new Date(discussionStart + DISCUSSION_MS + CHOICE_MS),
    });
  });

  it("ghép ngay ở giây 120, chỉ cho vào ở giây 150 và không tạo lại phòng", async () => {
    const sessionId = await createSession();
    await prisma.dropSession.update({ where: { id: sessionId }, data: { isTrial: true } });
    const a = await createUser("DUT");
    await register(sessionId, { userId: a, university: "DUT", axis: "TECH_DATA" });
    await register(sessionId, {
      userId: await createUser("DUE"),
      university: "DUE",
      axis: "BUSINESS_MODEL",
    });
    const at = new Date(clock.getTime() + 30_000);
    await expect(runMatch(sessionId)).rejects.toEqual(new Postponed(at));
    const [room] = await roomsOf(sessionId);
    expect(room!.participants).toHaveLength(2);
    clock = new Date(at.getTime() - 1);
    await expect(runMatch(sessionId)).rejects.toEqual(new Postponed(at));
    expect((await sessionState(sessionId)).status).toBe("MATCHING");
    expect(await findDropRoomMembership(prisma, room!.id, a)).toBeNull();
    expect(await findDropRoomSnapshot(prisma, room!.id, a)).toBeNull();
    clock = at;
    await Promise.all([runMatch(sessionId), runMatch(sessionId)]);
    expect(await sessionState(sessionId)).toMatchObject({ status: "DISCUSSING", matchedAt: at });
    expect(await roomsOf(sessionId)).toEqual([room]);
    expect(await findDropRoomMembership(prisma, room!.id, a)).not.toBeNull();
    expect(await findDropRoomSnapshot(prisma, room!.id, a)).not.toBeNull();
  });
  it("không ghép bù phiên thử đã hết hạn", async () => {
    const sessionId = await createSession();
    await prisma.dropSession.update({ where: { id: sessionId }, data: { isTrial: true } });
    clock = new Date(clock.getTime() + 600_000);
    await runMatch(sessionId);
    expect((await sessionState(sessionId)).status).toBe("CLOSED");
    expect(await roomsOf(sessionId)).toEqual([]);
  });
  it("trial waits for 120 + 30 seconds", async () => {
    const sessionId = await createSession();
    await prisma.dropSession.update({ where: { id: sessionId }, data: { isTrial: true } });
    const at = new Date(clock.getTime() + 30000);
    await expect(runMatch(sessionId)).rejects.toEqual(new Postponed(at));
    expect((await sessionState(sessionId)).status).toBe("MATCHING");
    clock = new Date(at.getTime() - 1);
    await expect(runMatch(sessionId)).rejects.toEqual(new Postponed(at));
    clock = at;
    await runMatch(sessionId);
    expect((await sessionState(sessionId)).status).toBe("POSTPONED");
  });
  it("chưa hết 2 phút COLLECTING thì dời job, không ghép", async () => {
    const sessionId = await createSession();
    const { startsAt } = await prisma.dropSession.findUniqueOrThrow({ where: { id: sessionId } });
    clock = new Date(startsAt.getTime() + COLLECTING_MS - 1_000);

    await expect(runMatch(sessionId)).rejects.toEqual(
      new Postponed(new Date(startsAt.getTime() + COLLECTING_MS)),
    );
    expect((await sessionState(sessionId)).status).toBe("COLLECTING");
  });

  it("TC-03: hai cá nhân → 1 phòng ONE_ON_ONE, phiên DISCUSSING, mốc 8 phút + 90 giây", async () => {
    const sessionId = await createSession();
    const a = await createUser("DUT");
    const b = await createUser("DUE");
    await register(sessionId, { userId: a, university: "DUT", axis: "TECH_DATA" });
    await register(sessionId, { userId: b, university: "DUE", axis: "BUSINESS_MODEL" });

    await runMatch(sessionId);

    const state = await sessionState(sessionId);
    expect(state).toMatchObject({ status: "DISCUSSING", randomSeed: SEED, matchedAt: clock });
    const [room, ...others] = await roomsOf(sessionId);
    expect(others).toHaveLength(0);
    expect(room).toMatchObject({
      kind: "ONE_ON_ONE",
      teamId: null,
      status: "DISCUSSING",
      discussionEndsAt: new Date(clock.getTime() + DISCUSSION_MS),
      choiceEndsAt: new Date(clock.getTime() + DISCUSSION_MS + CHOICE_MS),
    });
    expect(room?.participants.map((p) => p.userId).sort()).toEqual([a, b].sort());
    for (const participant of room?.participants ?? []) {
      expect(participant).toMatchObject({ side: "SOLO", isDecider: true });
    }
    const aliases = room?.participants.map((p) => p.alias) ?? [];
    expect(new Set(aliases).size).toBe(2);
    expect(aliases.some((alias) => alias.endsWith("Công nghệ"))).toBe(true);
    expect(aliases.some((alias) => alias.endsWith("Kinh doanh"))).toBe(true);
  });

  it("TC-06: số người lẻ → ghép 2 người ưu tiên, người còn lại nhận has_priority", async () => {
    const sessionId = await createSession();
    const a = await createUser("DUT");
    const b = await createUser("DUE");
    const c = await createUser("VKU");
    await register(sessionId, { userId: c, university: "VKU", axis: "TECH_DATA" });
    await register(sessionId, {
      userId: a,
      university: "DUT",
      axis: "TECH_DATA",
      hasPriority: true,
    });
    await register(sessionId, {
      userId: b,
      university: "DUE",
      axis: "PEOPLE_EXPERIENCE",
      hasPriority: true,
    });

    await runMatch(sessionId);

    const [room] = await roomsOf(sessionId);
    expect(room?.participants.map((p) => p.userId).sort()).toEqual([a, b].sort());
    const left = await prisma.dropRegistration.findFirstOrThrow({
      where: { sessionId, userId: c },
    });
    expect(left.hasPriority).toBe(true);
  });

  it("TC-07: chỉ 1 người hợp lệ → POSTPONED NO_ROOM_MATCHED, người đó nhận cờ ưu tiên", async () => {
    const sessionId = await createSession();
    const a = await createUser("DUT");
    const regId = await register(sessionId, { userId: a, university: "DUT", axis: "TECH_DATA" });

    await runMatch(sessionId);

    expect(await sessionState(sessionId)).toMatchObject({
      status: "POSTPONED",
      postponedReason: "NO_ROOM_MATCHED",
      matchedAt: null,
    });
    expect(await roomsOf(sessionId)).toHaveLength(0);
    const reg = await prisma.dropRegistration.findUniqueOrThrow({ where: { id: regId } });
    expect(reg.hasPriority).toBe(true);
  });

  it("TC-08: ghép Đội–ứng viên trước (đúng mảng, khác trường), rồi ghép 1-1 phần còn lại", async () => {
    const sessionId = await createSession();
    const leader = await createUser("DUT");
    const member = await createUser("DUT");
    const team = await prisma.team.create({
      data: { competitionId, name: "Đội Xanh", source: "DIRECT" },
    });
    await prisma.teamMember.createMany({
      data: [
        { teamId: team.id, competitionId, userId: leader, universityId: uni.DUT, role: "LEADER" },
        { teamId: team.id, competitionId, userId: member, universityId: uni.DUT, role: "MEMBER" },
      ],
    });
    const u1 = await createUser("DUT");
    const u2 = await createUser("DUE");
    const u3 = await createUser("VKU");
    await register(sessionId, {
      userId: leader,
      university: "DUT",
      axis: "BUSINESS_MODEL",
      teamId: team.id,
    });
    await register(sessionId, { userId: u1, university: "DUT", axis: "BUSINESS_MODEL" });
    await register(sessionId, { userId: u2, university: "DUE", axis: "BUSINESS_MODEL" });
    await register(sessionId, { userId: u3, university: "VKU", axis: "TECH_DATA" });

    await runMatch(sessionId);

    const rooms = await roomsOf(sessionId);
    const teamRoom = rooms.find((room) => room.kind === "TEAM_CANDIDATE");
    const oneOnOne = rooms.find((room) => room.kind === "ONE_ON_ONE");
    expect(rooms).toHaveLength(2);
    expect(teamRoom?.teamId).toBe(team.id);
    const byUser = new Map(teamRoom?.participants.map((p) => [p.userId, p]));
    expect(byUser.get(leader)).toMatchObject({ side: "TEAM", isDecider: true });
    expect(byUser.get(member)).toMatchObject({
      side: "TEAM",
      isDecider: false,
      registrationId: null,
    });
    expect(byUser.get(member)?.alias).toMatch(/ Đồng đội$/);
    expect(byUser.get(u2)).toMatchObject({ side: "CANDIDATE", isDecider: true });
    expect(oneOnOne?.participants.map((p) => p.userId).sort()).toEqual([u1, u3].sort());
  });

  it("đăng ký không đủ điều kiện (chưa xác nhận, chưa chấp thuận CHAT_HISTORY) bị loại, không nhận cờ ưu tiên", async () => {
    const sessionId = await createSession();
    const a = await createUser("DUT");
    const b = await createUser("DUE");
    const noConsent = await createUser("VKU", { chatConsent: false });
    const unconfirmed = await createUser("VKU");
    await register(sessionId, { userId: a, university: "DUT", axis: "TECH_DATA" });
    await register(sessionId, { userId: b, university: "DUE", axis: "TECH_DATA" });
    await register(sessionId, { userId: noConsent, university: "VKU", axis: "BUSINESS_MODEL" });
    await register(sessionId, {
      userId: unconfirmed,
      university: "VKU",
      axis: "BUSINESS_MODEL",
      confirmed: false,
    });

    await runMatch(sessionId);

    const [room] = await roomsOf(sessionId);
    expect(room?.participants.map((p) => p.userId).sort()).toEqual([a, b].sort());
    const flagged = await prisma.dropRegistration.count({
      where: { sessionId, hasPriority: true },
    });
    expect(flagged).toBe(0);
  });

  it("QT11: hạn chế ẩn danh đã qua hạn vẫn được ghép, còn hạn hoặc không ghi hạn thì bị loại", async () => {
    const sessionId = await createSession();
    const expired = await createUser("DUT");
    const active = await createUser("DUE");
    const stillRestricted = await createUser("VKU");
    const openEnded = await createUser("VKU");
    const restrict = (userId: string, anonRestrictedUntil: Date | null) =>
      prisma.user.update({
        where: { id: userId },
        data: { accountStatus: "ANON_RESTRICTED", anonRestrictedUntil },
      });
    // Hết hạn trước giờ ghép: API-46 đã nhận xác nhận thì Worker cũng phải nhận.
    await restrict(expired, new Date(clock.getTime() - 1));
    await restrict(stillRestricted, new Date(clock.getTime() + 60_000));
    await restrict(openEnded, null);
    await register(sessionId, { userId: expired, university: "DUT", axis: "TECH_DATA" });
    await register(sessionId, { userId: active, university: "DUE", axis: "TECH_DATA" });
    await register(sessionId, {
      userId: stillRestricted,
      university: "VKU",
      axis: "BUSINESS_MODEL",
    });
    await register(sessionId, { userId: openEnded, university: "VKU", axis: "BUSINESS_MODEL" });

    await runMatch(sessionId);

    const rooms = await roomsOf(sessionId);
    const matched = rooms.flatMap((room) => room.participants.map((p) => p.userId));
    expect(matched.sort()).toEqual([expired, active].sort());
  });

  it("QT12: chấp thuận CHAT_HISTORY bản cũ không được tính, kể cả khi bản hiện hành đã rút", async () => {
    const sessionId = await createSession();
    const a = await createUser("DUT");
    const b = await createUser("DUE");
    const oldOnly = await createUser("VKU", { chatConsent: false });
    await grantChatConsent(oldOnly, { policyVersion: OLD_POLICY_VERSION });
    const currentWithdrawn = await createUser("VKU", { chatConsent: false });
    await grantChatConsent(currentWithdrawn, { policyVersion: OLD_POLICY_VERSION });
    await grantChatConsent(currentWithdrawn, { withdrawnAt: STARTS_AT });
    await register(sessionId, { userId: a, university: "DUT", axis: "TECH_DATA" });
    await register(sessionId, { userId: b, university: "DUE", axis: "TECH_DATA" });
    await register(sessionId, { userId: oldOnly, university: "VKU", axis: "BUSINESS_MODEL" });
    await register(sessionId, {
      userId: currentWithdrawn,
      university: "VKU",
      axis: "BUSINESS_MODEL",
    });

    await runMatch(sessionId);

    const rooms = await roomsOf(sessionId);
    const matched = rooms.flatMap((room) => room.participants.map((p) => p.userId));
    expect(matched.sort()).toEqual([a, b].sort());
  });

  it("chạy lại sau khi đã ghép thì không tạo thêm phòng", async () => {
    const sessionId = await createSession();
    const a = await createUser("DUT");
    const b = await createUser("DUE");
    await register(sessionId, { userId: a, university: "DUT", axis: "TECH_DATA" });
    await register(sessionId, { userId: b, university: "DUE", axis: "BUSINESS_MODEL" });

    await runMatch(sessionId);
    await runMatch(sessionId);

    expect(await roomsOf(sessionId)).toHaveLength(1);
  });

  it("phiên dừng giữa chừng ở MATCHING thì lần chạy lại dùng đúng random_seed đã chốt", async () => {
    const sessionId = await createSession("MATCHING");
    await prisma.dropSession.update({ where: { id: sessionId }, data: { randomSeed: 777n } });
    const a = await createUser("DUT");
    const b = await createUser("DUE");
    await register(sessionId, { userId: a, university: "DUT", axis: "TECH_DATA" });
    await register(sessionId, { userId: b, university: "DUE", axis: "BUSINESS_MODEL" });

    await runMatch(sessionId);

    expect(await sessionState(sessionId)).toMatchObject({ status: "DISCUSSING", randomSeed: 777n });
  });

  it("hai lượt chạy song song chỉ ghép một lần (khóa dòng phiên)", async () => {
    const sessionId = await createSession();
    for (const [university, axis] of [
      ["DUT", "TECH_DATA"],
      ["DUE", "BUSINESS_MODEL"],
      ["VKU", "PEOPLE_EXPERIENCE"],
      ["DUT", "OPERATIONS_POLICY"],
    ] as const) {
      await register(sessionId, { userId: await createUser(university), university, axis });
    }

    await Promise.all([runMatch(sessionId), runMatch(sessionId)]);

    expect(await roomsOf(sessionId)).toHaveLength(2);
    expect(await prisma.dropParticipant.count({ where: { sessionId } })).toBe(4);
  });
});

describe("quét bù phiên ghép đội (cần Redis)", () => {
  const prefix = `udn-t068-${randomUUID().slice(0, 8)}`;
  let queue: Queue;

  beforeAll(() => {
    queue = new Queue(SCHEDULED_QUEUE, {
      connection: { url: readRedisUrl(process.env), maxRetriesPerRequest: null },
      prefix,
    });
  });

  afterAll(async () => {
    await queue?.obliterate({ force: true });
    await queue?.close();
  });

  it("hẹn job mở và ghép cho phiên sắp tới; quét lại không nhân đôi", async () => {
    // Các phiên từ ca trước trong DB thử nghiệm vẫn có thể nằm trong cửa sổ quét.
    await prisma.dropSession.updateMany({
      where: { competitionId, status: { in: ["SCHEDULED", "COLLECTING", "MATCHING"] } },
      data: { status: "POSTPONED", postponedReason: "TEST_ISOLATION" },
    });
    clock = new Date();
    const sessionId = await createSession("SCHEDULED", new Date(clock.getTime() + 60 * 60_000));
    const { startsAt } = await prisma.dropSession.findUniqueOrThrow({ where: { id: sessionId } });
    const { sweep } = jobs();
    clock = new Date(startsAt.getTime() - 60 * 60_000);
    const expectedIds = [openJobId(sessionId), matchJobId(sessionId)].sort();
    const delayedIds = async () => (await queue.getDelayed()).map((job) => job.id).sort();
    // BullMQ tính timestamp bằng Date.now(). Giữ nguyên bộ hẹn giờ I/O của Redis.
    const now = vi.spyOn(Date, "now").mockReturnValue(clock.getTime());
    try {
      expect(await sweep(queue)).toBe(2);
      expect(await delayedIds()).toEqual(expectedIds);
      const second = await sweep(queue);
      expect(await delayedIds()).toEqual(expectedIds);
      expect(second).toBe(0);
    } finally {
      now.mockRestore();
    }
    const open = await queue.getJob(openJobId(sessionId));
    const match = await queue.getJob(matchJobId(sessionId));
    expect(open?.name).toBe("drop-session-open");
    expect(match?.name).toBe("drop-session-match");
    expect(Math.abs((open?.timestamp ?? 0) + (open?.delay ?? 0) - startsAt.getTime())).toBeLessThan(
      1_000,
    );
    expect(
      Math.abs((match?.timestamp ?? 0) + (match?.delay ?? 0) - startsAt.getTime() - COLLECTING_MS),
    ).toBeLessThan(1_000);
  });

  it("không hẹn lịch cho DRAFT; quét lại sau PUBLISHED sẽ tạo hai job", async () => {
    const realNow = new Date();
    const sessionId = await createSession("SCHEDULED", new Date(realNow.getTime() + 60 * 60_000));
    await prisma.competition.update({ where: { id: competitionId }, data: { status: "DRAFT" } });
    const { sweep } = jobs();

    expect(await sweep(queue)).toBe(0);
    expect(await queue.getJob(openJobId(sessionId))).toBeUndefined();
    expect(await queue.getJob(matchJobId(sessionId))).toBeUndefined();

    await prisma.competition.update({
      where: { id: competitionId },
      data: { status: "PUBLISHED" },
    });
    expect(await sweep(queue)).toBeGreaterThanOrEqual(2);
    expect(await queue.getJob(openJobId(sessionId))).toBeDefined();
    expect(await queue.getJob(matchJobId(sessionId))).toBeDefined();
  });
});
