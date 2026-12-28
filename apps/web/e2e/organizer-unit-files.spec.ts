// Đơn vị tự gửi tệp minh chứng khi đăng ký và tự tải logo sau khi được duyệt (SC-21, API-77, 222-225).
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { expect, test, type Page } from "@playwright/test";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { SAFE_PDF } from "../lib/uploads/pdf-fixtures";
import { expectNoWcagViolationsFullPage } from "./axe";

const LOGO = "public/banners/bkshark-2026.jpg";
const EVIDENCE = {
  name: "Quyết định thành lập.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from(SAFE_PDF),
};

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
    userAgent: "Playwright-unit-files",
  });
  await page.context().clearCookies();
  await page.context().addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL }]);
}

test("đơn vị gửi tệp minh chứng, cấp trên mở được, rồi đơn vị tải và gỡ logo", async ({
  page,
  baseURL,
}, info) => {
  const factories = createTestFactories(db);
  const run = `${info.project.name}-${Date.now()}`;
  const university = await db.university.findFirstOrThrow({ where: { code: "VKU" } });
  const [representative, reviewer] = [await factories.user(), await factories.user()];
  const parent = await factories.organizerUnit({
    universityId: university.id,
    name: `Hội Sinh viên E2E ${run}`,
    unitType: "STUDENT_ASSOCIATION",
  });
  await db.organizerMember.create({
    data: {
      organizerUnitId: parent.id,
      userId: reviewer.id,
      addedById: reviewer.id,
      role: "LEAD",
    },
  });
  const name = `CLB Tin học E2E ${run}`;

  await signIn(page, baseURL!, representative);
  await page.goto("/organizer/units/new");
  await page.getByLabel(/Trường trực thuộc/).selectOption(university.id);
  await page.getByLabel(/Đơn vị quản lý trực tiếp/).selectOption(parent.id);
  await page.getByLabel(/Tên đơn vị/).fill(name);
  await page.getByLabel(/Người phụ trách/).fill("Nguyễn Văn An");
  await page.getByLabel(/Email liên hệ/).fill("clb@example.test");
  const submit = page.getByRole("button", { name: "Gửi đăng ký đơn vị" });
  await expect(submit).toHaveAttribute("aria-disabled", "true");
  await page.getByLabel("Tệp minh chứng").setInputFiles(EVIDENCE);
  await expectNoWcagViolationsFullPage(page, info);
  await submit.click();
  await expect(page.getByText(`Đã gửi hồ sơ ${name}`)).toBeVisible();

  await signIn(page, baseURL!, reviewer);
  await page.goto(`/organizer/units/${parent.id}/child-units`);
  const evidenceLink = page.getByRole("link", { name: new RegExp(`Xem minh chứng của ${name}`) });
  const href = await evidenceLink.getAttribute("href");
  const file = await page.request.get(href!);
  expect(file.headers()["content-type"]).toBe("application/pdf");
  expect(await file.text()).toBe(SAFE_PDF);

  const unit = await db.organizerUnit.findFirstOrThrow({ where: { name } });
  await db.organizerUnit.update({
    where: { id: unit.id },
    data: { status: "APPROVED", reviewedAt: new Date(), reviewedById: reviewer.id },
  });

  await signIn(page, baseURL!, representative);
  await page.goto("/organizer/units/new");
  const card = page.getByRole("listitem").filter({ hasText: name });
  await expect(card.locator('[data-organizer-logo="school"]')).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await card.getByRole("button", { name: /Thêm logo/ }).click();
  await (await chooser).setFiles(LOGO);
  await expect(card.getByText("Đã lưu logo.")).toBeVisible();
  const logo = card.locator('[data-organizer-logo="unit"]');
  await expect
    .poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await expectNoWcagViolationsFullPage(page, info);

  await card.getByRole("button", { name: /Gỡ logo/ }).click();
  await expect(card.locator('[data-organizer-logo="school"]')).toBeVisible();
});
