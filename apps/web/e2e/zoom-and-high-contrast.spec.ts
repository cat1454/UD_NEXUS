// Người dùng phóng to trang hoặc bật tương phản cao (T-521): không tràn ngang ở 320 px, nút trong hộp thoại
// không dịch chỗ, trạng thái chỉ thể hiện bằng nền vẫn nhìn ra khi hệ điều hành thay màu.
import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page } from "@playwright/test";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";

const HOUR_MS = 3_600_000;
const REASON = "MSSV chưa khớp với danh sách của trường.";
const CREATE_STEPS = 6;

async function withDb(run: (db: PrismaClient) => Promise<void>) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Thiếu DATABASE_URL cho E2E");
  const db = createPrismaClient(url);
  try {
    await run(db);
  } finally {
    await db.$disconnect();
  }
}

const factoriesOf = (db: PrismaClient) =>
  createTestFactories(db, { namespace: `z${randomUUID().slice(0, 8)}` });

async function signIn(
  db: PrismaClient,
  page: Page,
  user: { readonly id: string; readonly systemRole: string },
  baseURL: string,
) {
  const { token } = await createSession(db, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "Playwright T-521",
    now: new Date(),
  });
  await page.context().addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL }]);
}

/** Phần tử thò ra khỏi mép phải của màn hình. Bảng rộng nằm trong vùng cuộn riêng thì chỉ xét vùng cuộn. */
const overflowing = (page: Page, width: number) =>
  page.getByRole("main").evaluate(
    (main, limit) =>
      [
        ...main.querySelectorAll(
          "input, select, textarea, button, fieldset, section, [role=region]",
        ),
      ]
        .filter((element) => !element.parentElement?.closest("[role=region]"))
        .map((element) => ({
          name: `${element.tagName} ${element.getAttribute("name") ?? ""}`.trim(),
          right: Math.round(element.getBoundingClientRect().right),
        }))
        .filter((item) => item.right > limit),
    width,
  );

const pageWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

const backgroundOf = (locator: Locator) =>
  locator.evaluate((element) => getComputedStyle(element).backgroundColor);

/** Màu "mục đang chọn" mà hệ điều hành cấp cho trang. */
const highlightOf = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.cssText = "forced-color-adjust:none;background-color:Highlight";
    document.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });

/** Những từ trong phần tử bị cắt sang dòng khác ở giữa từ. */
const brokenWords = (locator: Locator) =>
  locator.evaluate((element) => {
    const broken: string[] = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      for (const word of (node.textContent ?? "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const tops = [...range.getClientRects()].map((rect) => Math.round(rect.top));
        if (new Set(tops).size > 1) broken.push(word[0]);
      }
    }
    return broken;
  });

const boxesOf = async (buttons: readonly Locator[]) => {
  const boxes = await Promise.all(buttons.map((button) => button.boundingBox()));
  return boxes.map((box) => box && { x: Math.round(box.x), y: Math.round(box.y) });
};

test.describe("phóng 400% (khung 320 px)", () => {
  test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL riêng");

  test("biểu mẫu Tạo cuộc thi không tràn ngang ở bước nào", async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "Khung được đặt riêng trong test");
    // 1280×1024 phóng 400% cho khung 320×256 với mật độ điểm ảnh gấp bốn.
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 320, height: 256 },
      deviceScaleFactor: 4,
    });
    try {
      const page = await context.newPage();
      await withDb(async (db) => {
        const factories = factoriesOf(db);
        const user = await factories.user({ systemRole: "STAFF" });
        await factories.consentRecord({ userId: user.id, policyVersion: CONSENT_POLICY_VERSION });
        const unit = await factories.organizerUnit({ contactUserId: user.id, status: "APPROVED" });
        await db.organizerMember.create({
          data: { organizerUnitId: unit.id, userId: user.id, role: "LEAD" },
        });
        await signIn(db, page, user, baseURL!);
      });
      await page.goto("/organizer/competitions/new");
      // Bước sau chỉ mở khi bước đầu đã đủ, nên điền tên trước; đường dẫn ngắn tự sinh từ tên.
      await page.locator('input[name="title"]').pressSequentially("Cuộc thi thử phóng to");
      const steps = page
        .getByRole("navigation", { name: "Các bước tạo cuộc thi" })
        .getByRole("listitem");
      for (let index = 0; index < CREATE_STEPS; index += 1) {
        await expect(steps.nth(index)).toHaveAttribute("aria-current", "step");
        expect(await overflowing(page, 320), `bước ${index + 1}`).toEqual([]);
        expect(await pageWidth(page), `bước ${index + 1}`).toBeLessThanOrEqual(320);
        if (index < CREATE_STEPS - 1) await page.getByRole("button", { name: /^Tiếp: / }).click();
      }
    } finally {
      await context.close();
    }
  });

  test("biểu mẫu Đăng tin tuyển ở trang đội không làm trang tràn ngang", async ({
    browser,
    baseURL,
  }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "Khung được đặt riêng trong test");
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 320, height: 568 },
      deviceScaleFactor: 3,
    });
    try {
      const page = await context.newPage();
      let teamId = "";
      await withDb(async (db) => {
        const factories = factoriesOf(db);
        const university = await factories.university();
        const user = await factories.user({
          universityId: university.id,
          verificationStatus: "DOMAIN_VERIFIED",
        });
        await factories.consentRecord({ userId: user.id, policyVersion: CONSENT_POLICY_VERSION });
        const competition = await factories.competition({
          status: "PUBLISHED",
          registrationDeadline: new Date(Date.now() + 240 * HOUR_MS),
          minTeamSize: 2,
          maxTeamSize: 4,
          minUniversities: 1,
        });
        const team = await db.team.create({
          data: { competitionId: competition.id, name: "Đội phóng to", source: "DIRECT" },
        });
        await db.teamMember.create({
          data: {
            teamId: team.id,
            competitionId: competition.id,
            userId: user.id,
            universityId: university.id,
            role: "LEADER",
          },
        });
        teamId = team.id;
        await signIn(db, page, user, baseURL!);
      });
      await page.goto(`/teams/${teamId}`);
      await page.getByRole("button", { name: "Đăng tin tuyển" }).click();
      await expect(page.getByRole("combobox", { name: /Mảng đội cần/ })).toBeVisible();
      expect(await overflowing(page, 320)).toEqual([]);
      expect(await pageWidth(page)).toBeLessThanOrEqual(320);
    } finally {
      await context.close();
    }
  });
});

test.describe("số thông báo chưa đọc trên tab", () => {
  test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL riêng");

  for (const { unread, label } of [
    { unread: 12, label: "12" },
    { unread: 120, label: "99+" },
  ]) {
    test(`${label} nằm gọn một dòng ở khung hẹp`, async ({ page, baseURL }, info) => {
      test.skip(info.project.name !== "chromium-desktop", "Khung được đặt riêng trong test");
      await withDb(async (db) => {
        const factories = factoriesOf(db);
        const university = await factories.university();
        const user = await factories.user({
          universityId: university.id,
          verificationStatus: "DOMAIN_VERIFIED",
        });
        await factories.consentRecord({ userId: user.id, policyVersion: CONSENT_POLICY_VERSION });
        await db.notification.createMany({
          data: Array.from({ length: unread }, (_, index) => ({
            userId: user.id,
            eventType: "DEADLINE_24H",
            channel: "IN_APP" as const,
            title: `Thông báo ${index + 1}`,
          })),
        });
        await signIn(db, page, user, baseURL!);
      });
      for (const width of [320, 360, 375]) {
        await page.setViewportSize({ width, height: 700 });
        await page.goto("/notifications");
        const tab = page.getByRole("tab", { name: "Thông báo", exact: true });
        await expect(tab.getByText(label, { exact: true })).toBeVisible();
        expect(await brokenWords(tab), `từ bị cắt ở ${width} px`).toEqual([]);
        expect(await pageWidth(page), `bề ngang ở ${width} px`).toBeLessThanOrEqual(width);
      }
    });
  }
});

test.describe("hộp thoại có ô bắt buộc", () => {
  test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL riêng");

  test("nút Hủy và nút xác nhận đứng yên khi vừa nhập lý do", async ({ page, baseURL }) => {
    const studentName = `Sinh viên chờ xét ${randomUUID().slice(0, 8)}`;
    await withDb(async (db) => {
      const factories = factoriesOf(db);
      const university = await factories.university({ isActive: true });
      const student = await factories.user({
        fullName: studentName,
        universityId: university.id,
        studentCode: "102240009",
        verificationStatus: "UNVERIFIED",
      });
      for (const purpose of ["CORE_PROCESSING", "STUDENT_CODE"]) {
        await factories.consentRecord({
          userId: student.id,
          purpose,
          policyVersion: CONSENT_POLICY_VERSION,
        });
      }
      await signIn(db, page, await factories.user({ systemRole: "ADMIN" }), baseURL!);
    });
    await page.goto("/admin/units");
    await page.getByRole("tab", { name: /Xác minh sinh viên/ }).click();
    await page.getByLabel("Tìm theo tên, email hoặc MSSV").fill(studentName);
    await page
      .locator("tr:visible, li:visible")
      .filter({ has: page.getByText(studentName, { exact: true }) })
      .getByRole("button", { name: "Từ chối", exact: true })
      .click();

    const dialog = page.getByRole("dialog");
    const buttons = [
      dialog.getByRole("button", { name: "Hủy", exact: true }),
      dialog.getByRole("button", { name: "Từ chối sinh viên" }),
    ];
    const hint = dialog.getByText("Nhập lý do để gửi");
    await expect(hint).toBeVisible();
    const before = await boxesOf(buttons);
    await dialog.getByLabel(/Lý do đối chiếu/).fill(REASON);
    await expect(hint).toHaveCount(0);
    expect(await boxesOf(buttons)).toEqual(before);
  });
});

test.describe("tương phản cao của hệ điều hành", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
  });

  test("tab đang chọn khác tab còn lại", async ({ page }) => {
    await page.goto("/");
    const tabs = page.getByRole("tablist", { name: "Vai trò" }).getByRole("tab");
    const selected = tabs.and(page.locator('[aria-selected="true"]'));
    await expect(selected).toHaveCount(1);
    const highlight = await highlightOf(page);
    expect(await backgroundOf(selected)).toBe(highlight);
    expect(await backgroundOf(tabs.last())).not.toBe(highlight);
  });

  test("thanh thời gian còn thấy phần đã đầy và khung", async ({ page }) => {
    await page.goto("/design-system");
    const track = page.locator(".ui-bar-track:visible").first();
    await track.scrollIntoViewIfNeeded();
    expect(await track.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
    expect(await backgroundOf(track.locator(".ui-bar-fill"))).toBe(await highlightOf(page));
  });

  test("công tắc cho thấy núm và trạng thái bật", async ({ page, baseURL }) => {
    test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL riêng");
    await withDb(async (db) => {
      const factories = factoriesOf(db);
      const university = await factories.university();
      const user = await factories.user({
        universityId: university.id,
        verificationStatus: "DOMAIN_VERIFIED",
      });
      await factories.consentRecord({ userId: user.id, policyVersion: CONSENT_POLICY_VERSION });
      await signIn(db, page, user, baseURL!);
    });
    await page.goto("/me");
    const toggle = page.getByRole("switch").first();
    const colors = async () => ({
      track: await backgroundOf(toggle.locator(".ui-switch-track")),
      knob: await backgroundOf(toggle.locator(".ui-switch-knob")),
    });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    const off = await colors();
    expect(off.knob).not.toBe(off.track);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    // Màu rãnh đổi dần nên chờ tới màu cuối.
    await expect.poll(async () => (await colors()).track).toBe(await highlightOf(page));
    const on = await colors();
    expect(on.knob).not.toBe(on.track);
    expect(off.track).not.toBe(on.track);
  });
});
