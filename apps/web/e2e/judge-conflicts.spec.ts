import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

async function setup(page: Page, baseURL: string) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Thiếu DATABASE_URL cho E2E");
  const db = createPrismaClient(url);
  const factories = createTestFactories(db);
  const organizer = await factories.user({ systemRole: "STAFF" });
  const judge = await factories.user({ systemRole: "STAFF" });
  const unit = await factories.organizerUnit({ contactUserId: organizer.id });
  await db.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
  });
  const competition = await factories.competition({
    organizerUnitId: unit.id,
    createdById: organizer.id,
    slug: `judge-coi-${randomUUID()}`,
    status: "JUDGING",
  });
  await db.invitation.create({
    data: {
      kind: "JUDGE",
      competitionId: competition.id,
      email: judge.email,
      tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
      status: "ACCEPTED",
      invitedById: organizer.id,
      acceptedById: judge.id,
      acceptedAt: new Date(),
      coiDeclaredAt: null,
      expiresAt: new Date(Date.now() + 604800000),
    },
  });
  const team = await db.team.create({
    data: { competitionId: competition.id, name: "Đội E2E", source: "DIRECT" },
  });
  const round = await db.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng chấm thử",
      status: "JUDGING",
      opensAt: new Date(Date.now() - 60000),
      submissionDeadline: new Date(Date.now() + 86400000),
      judgingDeadline: new Date(Date.now() + 86400000),
    },
  });
  await Promise.all(
    ["Tính khả thi", "Đổi mới sáng tạo", "Tác động xã hội"].map((name, index) =>
      db.rubricCriterion.create({
        data: {
          competitionId: competition.id,
          name,
          description: null,
          tieBreakPriority: index + 1,
          displayOrder: index + 1,
        },
      }),
    ),
  );
  const submission = await db.submission.create({
    data: {
      teamId: team.id,
      roundId: round.id,
      status: "UNDER_REVIEW",
      submittedVersionNo: 1,
      submittedAt: new Date(),
      officialLinkCheck: { version: 1, links: [] },
    },
  });
  await db.submissionVersion.create({
    data: {
      submissionId: submission.id,
      versionNo: 1,
      source: "OFFICIAL",
      createdById: organizer.id,
      content: { fields: { abstract: "Bài dự thi E2E" }, linksSnapshot: [], filesSnapshot: [] },
    },
  });
  const assignment = await db.judgeAssignment.create({
    data: {
      competitionId: competition.id,
      roundId: round.id,
      submissionId: submission.id,
      judgeId: judge.id,
      assignedById: organizer.id,
    },
  });
  const session = await createSession(db, {
    userId: judge.id,
    systemRole: judge.systemRole,
    now: new Date(),
    userAgent: "Playwright T-185",
  });
  if (!session) throw new Error("Không tạo được phiên Giám khảo");
  await page.context().addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);
  return {
    db,
    competition,
    team,
    assignment,
    organizer,
    judge,
    unit,
    cleanup: async () => {
      try {
        await db.judgeAssignment.deleteMany({ where: { competitionId: competition.id } });
        await db.judgeConflict.deleteMany({ where: { competitionId: competition.id } });
        await db.submissionVersion.deleteMany({ where: { submissionId: submission.id } });
        await db.submission.delete({ where: { id: submission.id } });
        await db.round.delete({ where: { id: round.id } });
        await db.team.delete({ where: { id: team.id } });
        await db.invitation.deleteMany({ where: { competitionId: competition.id } });
        await db.rubricCriterion.deleteMany({ where: { competitionId: competition.id } });
        await db.competition.delete({ where: { id: competition.id } });
        await db.organizerMember.deleteMany({ where: { organizerUnitId: unit.id } });
        await db.organizerUnit.delete({ where: { id: unit.id } });
        await db.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(
            "ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_no_update_delete",
          );
          await tx.auditLog.deleteMany({ where: { actorId: { in: [judge.id, organizer.id] } } });
          await tx.$executeRawUnsafe(
            "ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_no_update_delete",
          );
        });
        await db.user.deleteMany({ where: { id: { in: [judge.id, organizer.id] } } });
      } finally {
        await db.$disconnect();
      }
    },
  };
}

test("QT9: khai báo đội và khoa sau khi bài chấm bị chặn", async ({ page, baseURL }, info) => {
  test.skip(info.project.name === "chromium-tablet-touch", "Kiểm tra desktop và mobile");
  if (!baseURL) throw new Error("Thiếu baseURL");
  const data = await setup(page, baseURL);
  try {
    await page.goto(`/judge/assignments/${data.assignment.id}`);
    await expect(
      page.getByRole("status").filter({ hasText: "chưa khai báo xung đột lợi ích" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Đi tới khai báo xung đột lợi ích" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Đi tới khai báo xung đột lợi ích" }).click();
    await expect(page).toHaveURL(/\/judge\/conflicts/);
    await page.getByLabel("Đội thi").selectOption(data.team.id);
    await page.getByLabel(/Lý do/).fill("Quan hệ với đội");
    await page.getByRole("button", { name: "Thêm vào danh sách" }).click();
    await page.getByRole("textbox", { name: "Khoa / đơn vị" }).fill("Khoa Công nghệ thông tin");
    await page.getByLabel(/Lý do/).fill("Cùng đơn vị");
    await page.getByRole("button", { name: "Thêm vào danh sách" }).click();
    const trigger = page.getByRole("button", { name: "Lưu khai báo xung đột" }).first();
    await trigger.click();
    await expect(page.getByRole("dialog")).toContainText("sẽ được gỡ khỏi danh sách chấm");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.getByRole("dialog").getByRole("button", { name: "Đồng ý lưu khai báo" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Đã lưu khai báo" })).toBeVisible();
    await expect(page.getByText(/^Đã lưu lúc/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Danh sách xung đột" })).toBeFocused();
    await page.reload();
    await expect(page.getByText("Quan hệ với đội")).toBeVisible();
    await expect(page.getByText("Khoa Công nghệ thông tin")).toBeVisible();
    await expect(page.getByText(/Đã khai báo/)).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expectNoWcagViolations(page, info);
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
    if (info.project.name === "chromium-desktop")
      await page.screenshot({ path: "../../tmp/t185-1280.png", fullPage: true });
    if (info.project.name === "chromium-mobile")
      await page.screenshot({ path: "../../tmp/t185-375.png", fullPage: true });
  } finally {
    await data.cleanup();
  }
});

test("QT9: xác nhận không có xung đột rồi mở bài chấm", async ({ page, baseURL }, info) => {
  test.skip(info.project.name === "chromium-tablet-touch", "Kiểm tra desktop và mobile");
  if (!baseURL) throw new Error("Thiếu baseURL");
  const data = await setup(page, baseURL);
  try {
    await page.goto("/judge/conflicts");
    await page.getByRole("button", { name: "Xác nhận không có xung đột" }).click();
    await expect(page.getByRole("dialog")).toContainText(
      "Bạn xác nhận không có xung đột lợi ích nào trong cuộc thi này và sẵn sàng nhận phân công chấm điểm.",
    );
    await page.getByRole("dialog").getByRole("button", { name: "Đồng ý xác nhận" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Đã xác nhận không có xung đột" }),
    ).toBeVisible();
    await page.goto(`/judge/assignments/${data.assignment.id}`);
    await expect(page.getByRole("heading", { level: 1, name: "Bài dự thi" })).toBeVisible();
    await expect(page.getByText("COI_UNDECLARED")).toHaveCount(0);
    await expect(
      page.getByRole("status").filter({ hasText: "chưa khai báo xung đột lợi ích" }),
    ).toHaveCount(0);
  } finally {
    await data.cleanup();
  }
});
