// Test tích hợp bộ dữ liệu demo luồng nghiệp vụ sinh viên trên PostgreSQL thật.
// Mỗi lần chạy tạo một schema tạm, áp toàn bộ migration rồi xóa schema khi xong.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createPrismaClient, type PrismaClient } from "../client";
import { findProfileAchievements } from "../profile-achievements";
import {
  DEMO_COMPETITION_SLUGS,
  DEMO_CONSENT_CURRENT_VERSION,
  DEMO_INVITE_CODES,
  readStudentDemoOptions,
  resetStudentDemoScenario,
  resolveEveningDropSlotsVn,
  resolveMorningDropSlotsVn,
  seedStudentDemoScenario,
  StudentDemoConfigError,
} from "./demo-student-flow";
import { seedDatabase } from "./seed";

const run = promisify(execFile);
const packageDir = fileURLToPath(new URL("../..", import.meta.url));

const baseUrl = process.env.DATABASE_URL;
if (!baseUrl) {
  throw new Error(
    "Thiếu DATABASE_URL cho test tích hợp. Chạy `docker compose up -d postgres` và tạo .env từ .env.example.",
  );
}

const schemaName = `it_demo_${randomBytes(4).toString("hex")}`;
const testUrl = (() => {
  const url = new URL(baseUrl);
  url.searchParams.set("schema", schemaName);
  return url.toString();
})();

async function prismaCli(args: readonly string[]) {
  return run("pnpm", ["exec", "prisma", ...args], {
    cwd: packageDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    shell: process.platform === "win32",
  });
}

let prisma: PrismaClient;

beforeAll(async () => {
  await prismaCli(["migrate", "deploy"]);
  prisma = createPrismaClient(testUrl);
}, 120_000);

afterAll(async () => {
  if (prisma) {
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    await prisma.$disconnect();
  }
});

beforeEach(async () => {
  await resetStudentDemoScenario(prisma);
  await prisma.consentRecord.deleteMany();
  await prisma.user.deleteMany();
});

describe("readStudentDemoOptions", () => {
  it("từ chối chạy khi thiếu ALLOW_DEMO_SEED=true", () => {
    expect(() => readStudentDemoOptions({})).toThrow(StudentDemoConfigError);
    expect(() => readStudentDemoOptions({ ALLOW_DEMO_SEED: "false" })).toThrow(/ALLOW_DEMO_SEED/);
  });

  it("luôn từ chối chạy trên môi trường production (nexus.udn.vn)", () => {
    expect(() =>
      readStudentDemoOptions({
        ALLOW_DEMO_SEED: "true",
        WEB_ORIGIN: "https://nexus.udn.vn",
      }),
    ).toThrow(/production/i);
  });

  it("đọc đúng cờ dòng lệnh và kiểm tra URL whitelist", () => {
    const parsed = readStudentDemoOptions(
      {
        ALLOW_DEMO_SEED: "true",
        WEB_ORIGIN: "https://staging.danangtoiiu.live",
        DEMO_PRIMARY_EMAIL: "Student@Gmail.com",
      },
      ["--reset", "--with-live-room"],
    );
    expect(parsed.reset).toBe(true);
    expect(parsed.withLiveRoom).toBe(true);
    expect(parsed.primaryEmail).toBe("student@gmail.com");

    expect(() =>
      readStudentDemoOptions({
        ALLOW_DEMO_SEED: "true",
        DEMO_SLIDE_URL: "https://evil.example.net/slides",
      }),
    ).toThrow(/danh sách cho phép/);

    const withDate = readStudentDemoOptions({
      ALLOW_DEMO_SEED: "true",
      DEMO_DROP_DATE: "2026-12-22",
      DEMO_EVENING_DROP_DATE: "2026-12-21",
    });
    expect(withDate.dropDate).toBe("2026-12-22");
    expect(withDate.eveningDropDate).toBe("2026-12-21");

    expect(() =>
      readStudentDemoOptions({
        ALLOW_DEMO_SEED: "true",
        DEMO_DROP_DATE: "2026-02-30",
      }),
    ).toThrow(/ngày có thật/);

    expect(() =>
      readStudentDemoOptions({
        ALLOW_DEMO_SEED: "true",
        DEMO_DROP_DATE: "22/12/2026",
      }),
    ).toThrow(/YYYY-MM-DD/);

    expect(() =>
      readStudentDemoOptions({
        ALLOW_DEMO_SEED: "true",
        DEMO_EVENING_DROP_DATE: "21-12-2026",
      }),
    ).toThrow(/DEMO_EVENING_DROP_DATE/);

    const eveningSlots = resolveEveningDropSlotsVn(new Date("2026-12-21T10:00:00Z"));
    expect(eveningSlots).toHaveLength(13);
    expect(eveningSlots[0]?.startsAt.toISOString()).toBe("2026-12-21T11:00:00.000Z");
    expect(eveningSlots[12]?.startsAt.toISOString()).toBe("2026-12-21T17:00:00.000Z");

    const slots = resolveMorningDropSlotsVn(new Date("2026-12-21T10:00:00Z"));
    expect(slots).toHaveLength(9);
    expect(slots[0]?.startsAt.toISOString()).toBe("2026-12-22T01:00:00.000Z");
    expect(slots[8]?.startsAt.toISOString()).toBe("2026-12-22T05:00:00.000Z");
  });
});

describe("seedStudentDemoScenario", () => {
  it("chế độ LOCAL_SEED chạy lặp lại idempotent, qua mọi CHECK và hiển thị thành tích Giải Nhất", async () => {
    await seedDatabase(prisma, { includeDemoAccounts: true });

    const first = await seedStudentDemoScenario(prisma, { withLiveRoom: true });
    expect(first.mode).toBe("LOCAL_SEED");
    expect(first.ids.liveRoomId).not.toBeNull();
    expect(first.inviteCodes.teamB).toBe(DEMO_INVITE_CODES.teamB);

    const snapshot = {
      competitions: await prisma.competition.count(),
      teams: await prisma.team.count(),
      submissions: await prisma.submission.count(),
      feedPosts: await prisma.feedPost.count(),
      feedConnections: await prisma.feedConnection.count(),
      dropSessions: await prisma.dropSession.count(),
      dropRooms: await prisma.dropRoom.count(),
      savedConnections: await prisma.savedConnection.count(),
      takeawayCards: await prisma.takeawayCard.count(),
      pblProjects: await prisma.pblProject.count(),
      notifications: await prisma.notification.count(),
    };

    await seedStudentDemoScenario(prisma, { withLiveRoom: true });

    expect(await prisma.competition.count()).toBe(snapshot.competitions);
    expect(await prisma.team.count()).toBe(snapshot.teams);
    expect(await prisma.submission.count()).toBe(snapshot.submissions);
    expect(await prisma.feedPost.count()).toBe(snapshot.feedPosts);
    expect(await prisma.feedConnection.count()).toBe(snapshot.feedConnections);
    expect(await prisma.dropSession.count()).toBe(snapshot.dropSessions);
    expect(await prisma.dropRoom.count()).toBe(snapshot.dropRooms);
    expect(await prisma.savedConnection.count()).toBe(snapshot.savedConnections);
    expect(await prisma.takeawayCard.count()).toBe(snapshot.takeawayCards);
    expect(await prisma.pblProject.count()).toBe(snapshot.pblProjects);
    expect(await prisma.notification.count()).toBe(snapshot.notifications);

    const svDut = first.actors.find((a) => a.role === "primary")!;
    const achievements = await findProfileAchievements(prisma, svDut.userId);
    expect(achievements).toHaveLength(1);
    expect(achievements[0]?.outcome).toBe("AWARDED");
    expect(achievements[0]?.awardTitle).toBe("Giải Nhất");

    const liveRoom = await prisma.dropRoom.findUniqueOrThrow({
      where: { id: first.ids.liveRoomId! },
    });
    expect(liveRoom.status).toBe("DISCUSSING");
  });

  it("chế độ STAGING_BOUND gắn vào tài khoản Google thật, không hạ quyền và --reset giữ nguyên user thật", async () => {
    await seedDatabase(prisma, { includeDemoAccounts: false });
    const vku = await prisma.university.findUniqueOrThrow({ where: { code: "VKU" } });

    const realPrimary = await prisma.user.create({
      data: {
        authProvider: "GOOGLE",
        providerSubject: "google-sub-real-primary",
        email: "photobooth.demo@gmail.com",
        fullName: "Photobooth Real",
        systemRole: "STUDENT",
        verificationStatus: "UNVERIFIED",
        accountStatus: "ACTIVE",
      },
    });
    const realPartner = await prisma.user.create({
      data: {
        authProvider: "GOOGLE",
        providerSubject: "google-sub-real-partner",
        email: "teammate@vku.udn.vn",
        schoolEmail: "teammate@vku.udn.vn",
        fullName: "VKU Real",
        systemRole: "STUDENT",
        universityId: vku.id,
        verificationStatus: "DOMAIN_VERIFIED",
        verifiedAt: new Date(),
        accountStatus: "ACTIVE",
      },
    });

    const summary = await seedStudentDemoScenario(prisma, {
      primaryEmail: "Photobooth.Demo@gmail.com",
      partnerEmail: "teammate@vku.udn.vn",
      withLiveRoom: false,
    });
    expect(summary.mode).toBe("STAGING_BOUND");

    const primaryAfter = await prisma.user.findUniqueOrThrow({ where: { id: realPrimary.id } });
    expect(primaryAfter.providerSubject).toBe("google-sub-real-primary");
    expect(primaryAfter.fullName).toBe("Photobooth Real");
    expect(primaryAfter.verificationStatus).toBe("MANUALLY_VERIFIED");

    const partnerAfter = await prisma.user.findUniqueOrThrow({ where: { id: realPartner.id } });
    expect(partnerAfter.verificationStatus).toBe("DOMAIN_VERIFIED");
    expect(partnerAfter.universityId).toBe(vku.id);

    const primaryConsent = await prisma.consentRecord.findFirst({
      where: {
        userId: realPrimary.id,
        purpose: "CHAT_HISTORY",
        policyVersion: DEMO_CONSENT_CURRENT_VERSION,
        withdrawnAt: null,
      },
    });
    expect(primaryConsent).not.toBeNull();

    // Trưởng nhóm Đội B (mã DN26A8) luôn khác trường tài khoản chính.
    const primaryActor = summary.actors.find((a) => a.role === "primary")!;
    const recruiterActor = summary.actors.find((a) => a.role === "teamBRecruiter")!;
    expect(recruiterActor.universityCode).not.toBe(primaryActor.universityCode);

    await resetStudentDemoScenario(prisma);

    expect(await prisma.competition.count()).toBe(0);
    expect(await prisma.feedPost.count()).toBe(0);
    expect(await prisma.dropSession.count()).toBe(0);
    expect(
      await prisma.user.count({ where: { providerSubject: { startsWith: "demo-npc:" } } }),
    ).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: realPrimary.id } })).not.toBeNull();
    expect(await prisma.user.findUnique({ where: { id: realPartner.id } })).not.toBeNull();
  });

  it("chế độ SHARED_NPC chạy sạch với BKSHARK 2027 và 9 khung ghép đội sáng mai không có NPC", async () => {
    await seedDatabase(prisma, { includeDemoAccounts: false });
    const fixedNow = new Date("2026-12-21T10:00:00Z");

    const summary = await seedStudentDemoScenario(prisma, { now: fixedNow });
    expect(summary.mode).toBe("SHARED_NPC");
    expect(await prisma.competition.count()).toBe(4);
    expect(await prisma.feedPost.count()).toBe(5);
    expect(await prisma.team.findUnique({ where: { id: summary.ids.teamBId } })).toMatchObject({
      status: "RECRUITING",
      inviteCode: DEMO_INVITE_CODES.teamB,
    });
    expect(
      await prisma.team.findUnique({ where: { id: summary.ids.teamBksharkId } }),
    ).toMatchObject({
      status: "RECRUITING",
      inviteCode: DEMO_INVITE_CODES.teamBkshark,
    });

    const bkshark = await prisma.competition.findUniqueOrThrow({
      where: { slug: DEMO_COMPETITION_SLUGS.bkshark2027 },
      include: { rounds: true, rubricCriteria: true },
    });
    expect(bkshark.status).toBe("PUBLISHED");
    expect(bkshark.rounds).toHaveLength(3);
    expect(bkshark.rubricCriteria).toHaveLength(4);

    expect(summary.bksharkEveningSlots).toHaveLength(13);
    expect(summary.bksharkMorningSlots).toHaveLength(9);
    const bksharkSessions = await prisma.dropSession.findMany({
      where: { competitionId: bkshark.id },
      orderBy: { startsAt: "asc" },
      include: { registrations: true },
    });
    expect(bksharkSessions).toHaveLength(22);
    expect(bksharkSessions[0]?.startsAt.toISOString()).toBe("2026-12-21T11:00:00.000Z");
    expect(bksharkSessions[12]?.startsAt.toISOString()).toBe("2026-12-21T17:00:00.000Z");
    expect(bksharkSessions[13]?.startsAt.toISOString()).toBe("2026-12-22T01:00:00.000Z");
    expect(bksharkSessions[21]?.startsAt.toISOString()).toBe("2026-12-22T05:00:00.000Z");
    for (const session of bksharkSessions) {
      expect(session.status).toBe("SCHEDULED");
      expect(session.isTrial).toBe(false);
      expect(session.registrations).toHaveLength(0);
    }

    // Idempotent check
    await seedStudentDemoScenario(prisma, { now: fixedNow });
    expect(await prisma.competition.count()).toBe(4);
    expect(await prisma.dropSession.count({ where: { competitionId: bkshark.id } })).toBe(22);
    expect(await prisma.feedPost.count()).toBe(5);
  });
});
