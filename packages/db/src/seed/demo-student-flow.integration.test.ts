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
      DEMO_VERIFIED_EMAILS: "Thay@gmail.com, sv2@gmail.com:vku, thay@gmail.com",
    });
    expect(withDate.dropDate).toBe("2026-12-22");
    expect(withDate.eveningDropDate).toBe("2026-12-21");
    expect(withDate.verifiedEmails).toEqual(["thay@gmail.com", "sv2@gmail.com:VKU"]);

    expect(() =>
      readStudentDemoOptions({
        ALLOW_DEMO_SEED: "true",
        DEMO_VERIFIED_EMAILS: "not-an-email",
      }),
    ).toThrow(/DEMO_VERIFIED_EMAILS/);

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
  it("chặn seed và reset trước khi ghi nếu slug demo thuộc UUID khác", async () => {
    await seedStudentDemoScenario(prisma);
    const original = await prisma.competition.findUniqueOrThrow({
      where: { slug: DEMO_COMPETITION_SLUGS.bkshark2027 },
    });
    await prisma.competition.update({
      where: { id: original.id },
      data: { slug: "bkshark-renamed" },
    });
    const other = await prisma.competition.create({
      data: {
        slug: original.slug,
        title: "Cuộc thi tạo thủ công",
        organizerUnitId: original.organizerUnitId,
        createdById: original.createdById,
        template: original.template,
        registrationDeadline: original.registrationDeadline,
        minTeamSize: original.minTeamSize,
        maxTeamSize: original.maxTeamSize,
      },
    });
    try {
      const before = await prisma.competition.findMany({ orderBy: { id: "asc" } });
      await expect(seedStudentDemoScenario(prisma)).rejects.toThrow(StudentDemoConfigError);
      await expect(resetStudentDemoScenario(prisma)).rejects.toThrow(StudentDemoConfigError);
      expect(await prisma.competition.findMany({ orderBy: { id: "asc" } })).toEqual(before);
      expect(await prisma.dropSession.count({ where: { competitionId: original.id } })).toBe(22);
    } finally {
      await prisma.competition.deleteMany({ where: { id: other.id } });
    }
  });

  it("giữ nguyên consent đã thu hồi của vai trò thật và verifiedEmails khi chạy lại", async () => {
    const [primary, verified] = await Promise.all(
      ["primary", "verified"].map((name) =>
        prisma.user.create({
          data: {
            authProvider: "GOOGLE",
            providerSubject: `google-${name}`,
            email: `${name}@gmail.com`,
            fullName: name,
            systemRole: "STUDENT",
            verificationStatus: "UNVERIFIED",
            accountStatus: "ACTIVE",
          },
        }),
      ),
    );
    const options = {
      primaryEmail: primary!.email,
      verifiedEmails: [primary!.email, verified!.email],
    };
    const first = await seedStudentDemoScenario(prisma, options);
    expect(first.consentWarnings).toEqual([]);
    const where = { userId: { in: [primary!.id, verified!.id] } };
    await prisma.consentRecord.updateMany({ where, data: { withdrawnAt: new Date() } });
    const before = await prisma.consentRecord.findMany({ where, orderBy: { id: "asc" } });
    expect(before).toHaveLength(4);
    const second = await seedStudentDemoScenario(prisma, options);
    expect(second.consentWarnings).toHaveLength(4);
    for (const user of [primary!, verified!]) {
      for (const purpose of ["CORE_PROCESSING", "CHAT_HISTORY"]) {
        expect(second.consentWarnings).toContainEqual(
          expect.stringContaining(`${user.email} đã thu hồi ${purpose}`),
        );
      }
    }
    expect(await prisma.consentRecord.findMany({ where, orderBy: { id: "asc" } })).toEqual(before);
  });

  it("giữ phiên cũ, trạng thái và đăng ký khi seed cùng ngày hoặc đổi ngày", async () => {
    const now = new Date("2026-12-21T10:00:00Z");
    const first = await seedStudentDemoScenario(prisma, { now });
    const slot = first.bksharkMorningSlots[0]!;
    const legacyId = "019b1000-0000-7000-8000-000000000961";
    const previous = await prisma.dropSession.update({
      where: { id: slot.sessionId },
      data: {
        id: legacyId,
        status: "CLOSED",
        matchedAt: new Date(slot.startsAt),
        closedAt: new Date("2026-12-22T01:15:00Z"),
      },
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: first.actors[0]!.userId } });
    const registration = await prisma.dropRegistration.create({
      data: {
        sessionId: legacyId,
        userId: user.id,
        universityId: user.universityId!,
        kind: "INDIVIDUAL",
        statement: "Tìm đồng đội",
        primaryAxis: "TECH_DATA",
        rejectReason: [],
      },
    });
    const same = await seedStudentDemoScenario(prisma, { now });
    expect(same.bksharkMorningSlots[0]?.sessionId).toBe(legacyId);
    expect(same.bksharkEveningSlots).toEqual(first.bksharkEveningSlots);
    expect(await prisma.dropSession.findUnique({ where: { id: legacyId } })).toEqual(previous);
    const next = await seedStudentDemoScenario(prisma, {
      now,
      eveningDropDate: "2026-12-22",
      dropDate: "2026-12-23",
    });
    const nextIds = [...next.bksharkMorningSlots, ...next.bksharkEveningSlots].map(
      (s) => s.sessionId,
    );
    expect(
      await prisma.dropSession.count({ where: { competitionId: previous.competitionId } }),
    ).toBe(44);
    expect(
      await prisma.dropSession.count({
        where: { id: { in: nextIds }, registrations: { none: {} } },
      }),
    ).toBe(22);
    expect(await prisma.dropSession.findUnique({ where: { id: legacyId } })).toEqual(previous);
    expect(await prisma.dropRegistration.findUnique({ where: { id: registration.id } })).toEqual(
      registration,
    );
    await resetStudentDemoScenario(prisma);
    expect(await prisma.dropSession.count()).toBe(0);
  });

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

  it("verifiedEmails tự bật MANUALLY_VERIFIED + CHAT_HISTORY, giữ trường đã khai và không hạ quyền DOMAIN_VERIFIED", async () => {
    await seedDatabase(prisma, { includeDemoAccounts: false });
    const ued = await prisma.university.findUniqueOrThrow({ where: { code: "UED" } });
    const vku = await prisma.university.findUniqueOrThrow({ where: { code: "VKU" } });

    const profNoSchool = await prisma.user.create({
      data: {
        authProvider: "GOOGLE",
        providerSubject: "google-sub-prof",
        email: "thay.demo@gmail.com",
        fullName: "Thầy Hướng dẫn",
        systemRole: "STUDENT",
        verificationStatus: "UNVERIFIED",
        accountStatus: "ACTIVE",
      },
    });
    const studentWithSchool = await prisma.user.create({
      data: {
        authProvider: "GOOGLE",
        providerSubject: "google-sub-ued",
        email: "sv.ued@gmail.com",
        fullName: "SV UED",
        systemRole: "STUDENT",
        universityId: ued.id,
        studentCode: "312026001",
        verificationStatus: "UNVERIFIED",
        accountStatus: "ACTIVE",
      },
    });
    const verifiedVku = await prisma.user.create({
      data: {
        authProvider: "GOOGLE",
        providerSubject: "google-sub-vku",
        email: "sv.vku.real@vku.udn.vn",
        schoolEmail: "sv.vku.real@vku.udn.vn",
        fullName: "SV VKU Thật",
        systemRole: "STUDENT",
        universityId: vku.id,
        verificationStatus: "DOMAIN_VERIFIED",
        verifiedAt: new Date(),
        accountStatus: "ACTIVE",
      },
    });

    const summary = await seedStudentDemoScenario(prisma, {
      verifiedEmails: ["thay.demo@gmail.com:DUE", "sv.ued@gmail.com", "sv.vku.real@vku.udn.vn"],
    });
    expect(summary.mode).toBe("SHARED_NPC");
    expect(summary.verifiedUsers).toHaveLength(3);

    const profAfter = await prisma.user.findUniqueOrThrow({ where: { id: profNoSchool.id } });
    expect(profAfter.verificationStatus).toBe("MANUALLY_VERIFIED");
    expect(profAfter.universityId).not.toBeNull();

    const uedAfter = await prisma.user.findUniqueOrThrow({ where: { id: studentWithSchool.id } });
    expect(uedAfter.verificationStatus).toBe("MANUALLY_VERIFIED");
    expect(uedAfter.universityId).toBe(ued.id);

    const vkuAfter = await prisma.user.findUniqueOrThrow({ where: { id: verifiedVku.id } });
    expect(vkuAfter.verificationStatus).toBe("DOMAIN_VERIFIED");
    expect(vkuAfter.universityId).toBe(vku.id);

    for (const userId of [profNoSchool.id, studentWithSchool.id, verifiedVku.id]) {
      const chatConsent = await prisma.consentRecord.findFirst({
        where: {
          userId,
          purpose: "CHAT_HISTORY",
          policyVersion: DEMO_CONSENT_CURRENT_VERSION,
          withdrawnAt: null,
        },
      });
      expect(chatConsent).not.toBeNull();
    }

    await resetStudentDemoScenario(prisma);
    expect(await prisma.user.findUnique({ where: { id: profNoSchool.id } })).not.toBeNull();
    expect(await prisma.user.findUnique({ where: { id: studentWithSchool.id } })).not.toBeNull();
    expect(await prisma.user.findUnique({ where: { id: verifiedVku.id } })).not.toBeNull();
  });
});
