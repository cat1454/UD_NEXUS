import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

// T-091 (SC-27, B06): BTC bật cố vấn, mời, thu hồi và rút Cố vấn, chạy với API và PostgreSQL thật.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng");

const DAY_MS = 86_400_000;

async function withDb<T>(run: (db: ReturnType<typeof createPrismaClient>) => Promise<T>) {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    return await run(db);
  } finally {
    await db.$disconnect();
  }
}

/** Chủ trì đã đăng nhập, cuộc thi có một vòng đang mở và một Cố vấn đã nhận lời. */
function seed() {
  return withDb(async (db) => {
    const f = createTestFactories(db);
    const now = new Date();
    const [lead, mentor] = [await f.user(), await f.user()];
    await f.consentRecord({
      userId: lead.id,
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    });
    const unit = await f.organizerUnit({ contactUserId: lead.id });
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: lead.id, role: "LEAD" },
    });
    const competition = await f.competition({
      organizerUnitId: unit.id,
      createdById: lead.id,
      status: "PUBLISHED",
    });
    const round = await db.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng ý tưởng",
        opensAt: new Date(now.getTime() - DAY_MS),
        submissionDeadline: new Date(now.getTime() + 20 * DAY_MS),
        status: "OPEN",
      },
    });
    await db.invitation.create({
      data: {
        kind: "MENTOR",
        email: mentor.email.toLowerCase(),
        competitionId: competition.id,
        invitedById: lead.id,
        tokenHash: randomUUID().replaceAll("-", "").repeat(2),
        status: "ACCEPTED",
        acceptedById: mentor.id,
        acceptedAt: now,
        expiresAt: new Date(now.getTime() + 7 * DAY_MS),
      },
    });
    const session = await createSession(db, {
      userId: lead.id,
      systemRole: lead.systemRole,
      now,
      userAgent: "Playwright",
    });
    return { competition, round, mentor, token: session.token };
  });
}

test("BTC bật cố vấn cho vòng, mời Cố vấn, thu hồi lời mời và rút Cố vấn", async ({
  page,
  baseURL,
}, testInfo) => {
  const { competition, round, mentor, token } = await seed();
  await page.context().addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL! }]);
  await page.goto(`/organizer/competitions/${competition.id}`);
  await page.getByRole("link", { name: "Cố vấn", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Cố vấn chuyên môn" })).toBeVisible();

  // Bật cố vấn với hạn mức; số sai bị chặn ngay trên biểu mẫu.
  const roundForm = page.getByRole("form", { name: "Cố vấn ở Vòng ý tưởng" });
  await roundForm.getByRole("checkbox", { name: "Cho đội đặt lịch cố vấn" }).check();
  const quota = roundForm.getByRole("spinbutton", { name: "Số buổi tối đa mỗi đội" });
  await quota.fill("0");
  await expect(roundForm.getByText("Nhập số nguyên từ 1 đến 50.")).toBeVisible();
  await quota.fill("3");
  await roundForm.getByRole("button", { name: "Lưu" }).click();
  await expect(
    page.getByText("Vòng ý tưởng: mỗi đội được đặt tối đa 3 buổi cố vấn."),
  ).toBeVisible();
  expect(
    await withDb((db) => db.round.findUniqueOrThrow({ where: { id: round.id } })),
  ).toMatchObject({ mentoringEnabled: true, mentorSessionsPerTeam: 3 });

  // Mời: email sai báo lỗi, email đúng vào danh sách chờ.
  const mentors = page.getByRole("region", { name: "Danh sách Cố vấn" });
  const emails = mentors.getByRole("textbox", { name: "Mời Cố vấn bằng email" });
  await emails.fill("khong-phai-email");
  await mentors.getByRole("button", { name: "Gửi lời mời" }).click();
  await expect(mentors.getByRole("alert")).toContainText("không hợp lệ");
  await emails.fill(`covan-${randomUUID().slice(0, 8)}@dut.udn.vn`);
  await mentors.getByRole("button", { name: "Gửi lời mời" }).click();
  await expect(page.getByText("Đã tạo 1 lời mời.")).toBeVisible();
  const pending = mentors.getByRole("button", { name: /^Thu hồi Lời mời/ });
  await expect(pending).toBeVisible();

  // Đưa ô nhập ra giữa màn hình để đầu trang và thanh điều hướng không che nút khi axe đo vùng chạm.
  await emails.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await expectNoWcagViolations(page, testInfo);
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
  await testInfo.attach("co-van.png", {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });

  // Thu hồi và rút đều cần lý do.
  const dialog = page.getByRole("dialog");
  await pending.click();
  await dialog.getByRole("button", { name: "Thu hồi lời mời" }).click();
  await expect(dialog.getByText("Nhập lý do trước khi tiếp tục.")).toBeVisible();
  await expectNoWcagViolations(page, testInfo);
  await dialog.getByRole("textbox", { name: /Lý do/ }).fill("Gửi nhầm địa chỉ.");
  await dialog.getByRole("button", { name: "Thu hồi lời mời" }).click();
  await expect(page.getByText("Đã thu hồi lời mời.")).toBeVisible();

  await mentors.getByRole("button", { name: `Rút ${mentor.fullName}` }).click();
  await dialog.getByRole("textbox", { name: /Lý do/ }).fill("Cố vấn bận công tác.");
  await dialog.getByRole("button", { name: "Rút Cố vấn" }).click();
  await expect(page.getByText(`Đã rút ${mentor.fullName} khỏi cuộc thi.`)).toBeVisible();
  await expect(page.getByText("chưa có Cố vấn nào nhận lời")).toBeVisible();
  const statuses = await withDb((db) =>
    db.invitation.findMany({ where: { competitionId: competition.id }, select: { status: true } }),
  );
  expect(statuses.map(({ status }) => status)).toEqual(["REVOKED", "REVOKED"]);
});
