import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createDropMessageReport, createSavedConnectionMessageReport } from "./moderation-reports";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "./testing/factories";

let db: IsolatedTestDatabase;
let factories: TestFactories;
let reporterIds: string[];
let outsiderId: string;
let targetId: string;
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t101");
  factories = createTestFactories(db.prisma);
}, 120_000);

beforeEach(async () => {
  await db.reset();
  const university = await factories.university();
  const owner = await factories.user({ verificationStatus: "DOMAIN_VERIFIED" });
  const unit = await factories.organizerUnit({
    universityId: university.id,
    contactUserId: owner.id,
  });
  const competition = await factories.competition({
    organizerUnitId: unit.id,
    createdById: owner.id,
  });
  const session = await factories.dropSession({ competitionId: competition.id, status: "CLOSED" });
  const room = await db.prisma.dropRoom.create({
    data: {
      sessionId: session.id,
      kind: "ONE_ON_ONE",
      status: "CLOSED",
      discussionEndsAt: new Date("2027-01-01T00:08:00Z"),
      choiceEndsAt: new Date("2027-01-01T00:09:30Z"),
    },
  });
  const users = await Promise.all(
    Array.from({ length: 5 }, (_, i) =>
      factories.user({
        verificationStatus: i === 4 ? "UNVERIFIED" : "DOMAIN_VERIFIED",
        universityId: university.id,
      }),
    ),
  );
  outsiderId = users[4]!.id;
  reporterIds = users.slice(0, 3).map((user) => user.id);
  const participants = await Promise.all(
    users.slice(0, 4).map((user, index) =>
      db.prisma.dropParticipant.create({
        data: {
          sessionId: session.id,
          roomId: room.id,
          userId: user.id,
          side: "SOLO",
          alias: `Alias ${index}`,
          isDecider: index < 2,
        },
      }),
    ),
  );
  const target = await db.prisma.dropMessage.create({
    data: {
      roomId: room.id,
      participantId: participants[0]!.id,
      kind: "USER",
      body: "Evidence body",
      purgeAfter: new Date("2027-04-01T00:00:00Z"),
    },
  });
  targetId = target.id;
});

afterAll(async () => {
  await db?.drop();
});

const report = (reporterId: string, reasonCode = "SPAM") =>
  createDropMessageReport(db.prisma, { reporterId, targetId, reasonCode, detail: null });

describe("createDropMessageReport (T-101, PostgreSQL)", () => {
  it("lưu snapshot giới hạn, giữ hai báo cáo OPEN và ẩn ở báo cáo hợp lệ thứ ba", async () => {
    expect(await report(reporterIds[0]!)).toMatchObject({ kind: "CREATED", status: "OPEN" });
    expect(await report(reporterIds[1]!)).toMatchObject({ kind: "CREATED", status: "OPEN" });
    expect(
      (await db.prisma.dropMessage.findUniqueOrThrow({ where: { id: targetId } })).isHidden,
    ).toBe(false);

    const third = await report(reporterIds[2]!);
    expect(third).toMatchObject({ kind: "CREATED", status: "AUTO_HIDDEN" });
    expect(
      (await db.prisma.dropMessage.findUniqueOrThrow({ where: { id: targetId } })).isHidden,
    ).toBe(true);
    const reports = await db.prisma.moderationReport.findMany({
      where: { targetId },
      orderBy: { createdAt: "asc" },
    });
    expect(reports).toHaveLength(3);
    expect(reports[0]!.id).toMatch(UUID_V7);
    expect(reports.map((entry) => entry.status)).toEqual([
      "AUTO_HIDDEN",
      "AUTO_HIDDEN",
      "AUTO_HIDDEN",
    ]);
    expect(reports[0]!.evidenceSnapshot).toMatchObject({
      kind: "USER",
      body: "Evidence body",
      alias: "Alias 0",
    });
    expect(typeof (reports[0]!.evidenceSnapshot as { createdAt: unknown }).createdAt).toBe(
      "string",
    );
    expect(JSON.stringify(reports[0]!.evidenceSnapshot)).not.toContain("@example.com");
  });

  it("không cho báo cáo trùng tài khoản; loại target ẩn hoặc ngoài quyền đều không tiết lộ", async () => {
    expect(await report(reporterIds[0]!)).toMatchObject({ kind: "CREATED" });
    expect(await report(reporterIds[0]!)).toEqual({ kind: "DUPLICATE" });
    expect(await report(outsiderId)).toEqual({ kind: "NOT_FOUND" });
    await db.prisma.dropMessage.update({ where: { id: targetId }, data: { isHidden: true } });
    expect(await report(reporterIds[1]!)).toEqual({ kind: "NOT_FOUND" });
  });

  it("tài khoản chưa xác minh không làm tăng ngưỡng ẩn", async () => {
    const unverified = await factories.user({ verificationStatus: "UNVERIFIED" });
    const membershipTarget = await db.prisma.dropParticipant.findFirstOrThrow({
      where: { userId: reporterIds[0] },
      select: { sessionId: true, roomId: true },
    });
    await db.prisma.dropParticipant.create({
      data: {
        ...membershipTarget,
        userId: unverified.id,
        side: "SOLO",
        alias: "Unverified",
        isDecider: false,
      },
    });
    expect(await report(reporterIds[0]!)).toMatchObject({ kind: "CREATED", status: "OPEN" });
    expect(await report(reporterIds[1]!)).toMatchObject({ kind: "CREATED", status: "OPEN" });
    expect(await report(unverified.id)).toMatchObject({ kind: "CREATED", status: "OPEN" });
    expect(
      (await db.prisma.dropMessage.findUniqueOrThrow({ where: { id: targetId } })).isHidden,
    ).toBe(false);
  });

  it("tuần tự hóa báo cáo đồng thời, giữ unique mỗi tài khoản và ẩn đúng một lần", async () => {
    const results = await Promise.all(reporterIds.map((reporterId) => report(reporterId)));
    expect(results.filter((result) => result.kind === "CREATED")).toHaveLength(3);
    expect(
      results.filter((result) => result.kind === "CREATED" && result.status === "AUTO_HIDDEN"),
    ).toHaveLength(1);
    expect(await db.prisma.moderationReport.count({ where: { targetId } })).toBe(3);
    expect(
      (await db.prisma.dropMessage.findUniqueOrThrow({ where: { id: targetId } })).isHidden,
    ).toBe(true);
  });

  it("rollback: lỗi khi ẩn nội dung cũng rollback báo cáo thứ ba và các trạng thái", async () => {
    await report(reporterIds[0]!);
    await report(reporterIds[1]!);
    await db.prisma.$executeRawUnsafe(`
      CREATE FUNCTION reject_report_hide() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.is_hidden = true THEN RAISE EXCEPTION 'test hide rollback'; END IF;
        RETURN NEW;
      END;
      $$
    `);
    await db.prisma.$executeRawUnsafe(`
      CREATE TRIGGER reject_report_hide BEFORE UPDATE OF is_hidden ON drop_messages
      FOR EACH ROW EXECUTE FUNCTION reject_report_hide()
    `);
    await expect(report(reporterIds[2]!)).rejects.toThrow("test hide rollback");
    await db.prisma.$executeRawUnsafe("DROP TRIGGER reject_report_hide ON drop_messages");
    await db.prisma.$executeRawUnsafe("DROP FUNCTION reject_report_hide()");
    expect(await db.prisma.moderationReport.count({ where: { targetId } })).toBe(2);
    expect(
      (await db.prisma.dropMessage.findUniqueOrThrow({ where: { id: targetId } })).isHidden,
    ).toBe(false);
    expect(
      await db.prisma.moderationReport.count({ where: { targetId, status: "AUTO_HIDDEN" } }),
    ).toBe(0);
  });

  it("cho hai bên báo cáo tin SAVED ở OPEN/CLOSED/EXPIRED; từ chối người ngoài và giữ snapshot", async () => {
    const author = await db.prisma.dropParticipant.findFirstOrThrow({
      where: { userId: reporterIds[1], isDecider: true },
      select: { id: true, roomId: true, alias: true },
    });
    const { id: connectionId } = await db.prisma.savedConnection.create({
      data: {
        roomId: author.roomId,
        status: "OPEN",
        expiresAt: new Date("2027-01-01T00:00:00Z"),
      },
      select: { id: true },
    });

    for (const status of ["OPEN", "CLOSED", "EXPIRED"] as const) {
      await db.prisma.savedConnection.update({ where: { id: connectionId }, data: { status } });
      const message = await db.prisma.savedConnectionMessage.create({
        data: {
          connectionId,
          participantId: author.id,
          body: `Saved evidence ${status}`,
          purgeAfter: new Date("2027-04-01T00:00:00Z"),
        },
      });
      expect(
        await createSavedConnectionMessageReport(db.prisma, {
          reporterId: reporterIds[0]!,
          targetId: message.id,
          reasonCode: "HARASSMENT",
          detail: null,
        }),
      ).toMatchObject({ kind: "CREATED", status: "OPEN" });
      expect(
        await createSavedConnectionMessageReport(db.prisma, {
          reporterId: outsiderId,
          targetId: message.id,
          reasonCode: "HARASSMENT",
          detail: null,
        }),
      ).toEqual({ kind: "NOT_FOUND" });
      const saved = await db.prisma.moderationReport.findFirstOrThrow({
        where: { targetId: message.id },
      });
      expect(saved.evidenceSnapshot).toMatchObject({
        body: `Saved evidence ${status}`,
        alias: author.alias,
        connectionStatusAtReport: status,
      });
    }
  });

  it("serializes concurrent SAVED reports and returns duplicate for the same account", async () => {
    const author = await db.prisma.dropParticipant.findFirstOrThrow({
      where: { userId: reporterIds[1], isDecider: true },
      select: { id: true, roomId: true },
    });
    const { id: connectionId } = await db.prisma.savedConnection.create({
      data: { roomId: author.roomId, expiresAt: new Date("2027-01-01T00:00:00Z") },
      select: { id: true },
    });
    const savedMessage = await db.prisma.savedConnectionMessage.create({
      data: {
        connectionId,
        participantId: author.id,
        body: "Parallel saved evidence",
        purgeAfter: new Date("2027-04-01T00:00:00Z"),
      },
    });
    const send = (reporterId: string) =>
      createSavedConnectionMessageReport(db.prisma, {
        reporterId,
        targetId: savedMessage.id,
        reasonCode: "SPAM",
        detail: null,
      });
    const [first, duplicate, second] = await Promise.all([
      send(reporterIds[0]!),
      send(reporterIds[0]!),
      send(reporterIds[1]!),
    ]);
    expect([first, duplicate, second].filter((item) => item.kind === "CREATED")).toHaveLength(2);
    expect([first, duplicate, second].filter((item) => item.kind === "DUPLICATE")).toHaveLength(1);
    expect(await db.prisma.moderationReport.count({ where: { targetId: savedMessage.id } })).toBe(
      2,
    );
  });
});
