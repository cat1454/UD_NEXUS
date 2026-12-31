// Ban tổ chức thêm ảnh cho đội đạt giải, khách thấy ảnh ở trang kết quả (SC-29, SC-03, API-226 đến 229).
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { finalizeRoundScoring } from "@ud-nexus/results-publisher/testing";
import { expect, test, type Page } from "@playwright/test";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolationsFullPage } from "./axe";

const PHOTO = "public/banners/bkshark-2026.jpg";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL thử nghiệm riêng");

let db: PrismaClient;
test.beforeAll(() => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("Cần DATABASE_URL trỏ tới CSDL thử nghiệm");
  db = createPrismaClient(databaseUrl);
});
test.afterAll(() => db.$disconnect());

async function signIn(page: Page, baseURL: string, user: { id: string; systemRole: string }) {
  const consent = {
    userId: user.id,
    purpose: "CORE_PROCESSING",
    policyVersion: CONSENT_POLICY_VERSION,
  };
  await db.consentRecord.createMany({
    data: [{ ...consent, grantedAt: new Date() }],
    skipDuplicates: true,
  });
  const { token } = await createSession(db, {
    userId: user.id,
    systemRole: user.systemRole,
    now: new Date(),
    userAgent: "Playwright-result-photos",
  });
  await page.context().clearCookies();
  await page.context().addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL }]);
}

async function seedPublishedResults(run: string) {
  const factories = createTestFactories(db);
  const university = await db.university.findFirstOrThrow({ where: { code: "VKU" } });
  const lead = await factories.user();
  const unit = await factories.organizerUnit({
    universityId: university.id,
    name: `Đơn vị ảnh giải ${run}`,
  });
  await db.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: lead.id, addedById: lead.id, role: "LEAD" },
  });
  const competition = await db.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: `anh-giai-${run}`,
      title: `Cuộc thi ảnh giải ${run}`,
      template: "STARTUP_3_ROUNDS",
      status: "RESULTS_PUBLISHED",
      registrationDeadline: new Date("2026-03-01Z"),
      minTeamSize: 1,
      maxTeamSize: 4,
      createdById: lead.id,
    },
  });
  const round = await db.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Chung kết",
      status: "DONE",
      opensAt: new Date("2026-03-02Z"),
      submissionDeadline: new Date("2026-03-09Z"),
      resultsPublishedAt: new Date("2026-03-11Z"),
    },
  });
  for (const [name, awardTitle, medal] of [
    ["Đội Hải Đăng", "Giải Nhất", "GOLD"],
    ["Đội Sao Biển", "Giải Nhì", "SILVER"],
    ["Đội Cánh Buồm", "Giải Khuyến khích", null],
  ] as const) {
    const team = await db.team.create({
      data: { competitionId: competition.id, name, source: "DIRECT", status: "ELIGIBLE" },
    });
    await db.submission.create({
      data: { teamId: team.id, roundId: round.id, status: "SUBMITTED" },
    });
    await db.competitionResult.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        teamId: team.id,
        status: "PUBLISHED",
        outcome: "AWARDED",
        awardTitle,
        medal,
        publishedAt: new Date("2026-03-11Z"),
      },
    });
  }
  await finalizeRoundScoring(db, round.id);
  return { lead, competition, round };
}

test("Ban tổ chức thêm rồi gỡ ảnh đội đạt giải, khách thấy ảnh ở trang kết quả", async ({
  page,
  baseURL,
}, info) => {
  const { lead, competition, round } = await seedPublishedResults(
    `${info.project.name}-${Date.now()}`,
  );
  await signIn(page, baseURL!, lead);
  await page.goto(`/organizer/competitions/${competition.id}/results?roundId=${round.id}`);
  const photos = page.getByRole("region", { name: "Ảnh đội đạt giải" });
  await expect(photos.getByRole("heading", { level: 3 })).toHaveText([
    /Đội Hải Đăng/,
    /Đội Sao Biển/,
    /Đội Cánh Buồm/,
  ]);
  for (const name of ["Đội Hải Đăng", "Đội Cánh Buồm"]) {
    const row = photos.getByRole("listitem").filter({ hasText: name });
    const chooser = page.waitForEvent("filechooser");
    await row.getByRole("button", { name: `Thêm ảnh ${name}` }).click();
    await (await chooser).setFiles(PHOTO);
    await expect(row.getByText("Đã lưu ảnh.")).toBeVisible();
    await expect(row.getByRole("img", { name: `Ảnh tập thể ${name}` })).toBeVisible();
  }
  await expectNoWcagViolationsFullPage(page, info);

  await page.context().clearCookies();
  await page.goto(`/competitions/${competition.slug}/results`);
  const winner = page.getByRole("img", { name: "Ảnh tập thể Đội Hải Đăng" });
  await expect
    .poll(() => winner.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await expect(page.getByRole("img", { name: /^Ảnh tập thể/ })).toHaveCount(2);
  await expect(page.getByRole("heading", { name: /Đội Sao Biển/ })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await expectNoWcagViolationsFullPage(page, info);

  await signIn(page, baseURL!, lead);
  await page.goto(`/organizer/competitions/${competition.id}/results?roundId=${round.id}`);
  const row = photos.getByRole("listitem").filter({ hasText: "Đội Hải Đăng" });
  await row.getByRole("button", { name: "Gỡ ảnh Đội Hải Đăng" }).click();
  await expect(row.getByText("Chưa có ảnh")).toBeVisible();
});

test("Chủ trì trao thêm giải phụ rồi gỡ, khách thấy giải ở trang kết quả", async ({
  page,
  baseURL,
}, info) => {
  const { lead, competition, round } = await seedPublishedResults(
    `phu-${info.project.name}-${Date.now()}`,
  );
  await signIn(page, baseURL!, lead);
  await page.goto(`/organizer/competitions/${competition.id}/results?roundId=${round.id}`);
  const extras = page.getByRole("region", { name: "Giải phụ" });

  await extras.getByRole("button", { name: "Trao giải phụ" }).click();
  await expect(extras.getByText("Nhập tên giải.")).toBeVisible();
  await expect(extras.getByText("Chọn đội nhận giải.")).toBeVisible();

  await extras.getByLabel("Tên giải phụ").fill("Đội được yêu thích nhất");
  await extras.getByLabel("Đội nhận giải").selectOption({ label: "Đội Hải Đăng" });
  await extras.getByRole("button", { name: "Trao giải phụ" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Trao “Đội được yêu thích nhất” cho Đội Hải Đăng?");
  await expectNoWcagViolationsFullPage(page, info);
  await dialog.getByRole("button", { name: "Trao giải phụ" }).click();
  await expect(extras.getByRole("status")).toContainText("Đã trao “Đội được yêu thích nhất”");
  await expectNoWcagViolationsFullPage(page, info);

  await page.context().clearCookies();
  await page.goto(`/competitions/${competition.slug}/results`);
  // Đội giữ giải Nhất và có thêm giải phụ.
  await expect(page.getByText("Đội được yêu thích nhất")).toBeVisible();
  await expect(page.getByText("Đội Hải Đăng", { exact: true })).toHaveCount(2);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await expectNoWcagViolationsFullPage(page, info);

  await signIn(page, baseURL!, lead);
  await page.goto(`/organizer/competitions/${competition.id}/results?roundId=${round.id}`);
  await extras.getByRole("button", { name: /Gỡ giải Đội được yêu thích nhất/ }).click();
  await dialog.getByRole("button", { name: "Gỡ giải phụ" }).click();
  await expect(extras.getByRole("status")).toContainText("Đã gỡ");
  await expect(extras.getByRole("listitem")).toHaveCount(0);
});

test("Ban tổ chức tải ảnh nền tự thiết kế, trang kết quả dùng ảnh đó rồi trở lại nền màu khi gỡ", async ({
  page,
  baseURL,
}, info) => {
  const { lead, competition } = await seedPublishedResults(
    `nen-${info.project.name}-${Date.now()}`,
  );
  await signIn(page, baseURL!, lead);
  await page.goto(`/organizer/competitions/${competition.id}`);
  const form = page.locator("form").filter({ hasText: "Ảnh nền trang kết quả" });
  await form.getByLabel("Ảnh nền trang kết quả").setInputFiles(PHOTO);
  await form.getByRole("button", { name: "Tải ảnh lên" }).click();
  await expect(form.getByRole("button", { name: "Gỡ ảnh" })).toBeVisible();
  await expect(page.locator("[data-stage-backdrop]")).toBeAttached();
  await expectNoWcagViolationsFullPage(page, info);

  await page.context().clearCookies();
  await page.goto(`/competitions/${competition.slug}/results`);
  const backdrop = page.locator("[data-stage-backdrop]");
  await expect(backdrop).toBeAttached();
  const url = await backdrop.evaluate(
    (element) => /url\("([^"]+)"\)/.exec(getComputedStyle(element).backgroundImage)?.[1],
  );
  expect((await page.request.get(url!)).headers()["content-type"]).toBe("image/jpeg");
  // Ảnh tràn hết bề ngang nhưng trang không cuộn ngang được.
  await page.evaluate(() => window.scrollTo(100, 0));
  expect(await page.evaluate(() => window.scrollX)).toBe(0);
  await expectNoWcagViolationsFullPage(page, info);

  await signIn(page, baseURL!, lead);
  await page.goto(`/organizer/competitions/${competition.id}`);
  await form.getByRole("button", { name: "Gỡ ảnh" }).click();
  await expect(page.locator("[data-stage-backdrop]")).toHaveCount(0);
});
