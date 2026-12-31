// Lỗi thoáng qua hiện nổi, không đẩy trang; gửi biểu mẫu sai thì con trỏ tới ô sai đầu tiên (T-512).
import { randomUUID } from "node:crypto";

import { expect, test, type Page, type Route } from "@playwright/test";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

const DAY_MS = 86_400_000;
const main = (page: Page) => page.getByRole("main");
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });

async function withDb(run: (db: PrismaClient) => Promise<void>) {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    await run(db);
  } finally {
    await db.$disconnect();
  }
}

/** Sinh viên đã xác thực, đồng thời là Chủ trì của một cuộc thi. */
async function signIn(db: PrismaClient, page: Page, baseURL: string) {
  const factories = createTestFactories(db, { namespace: `f${randomUUID().slice(0, 8)}` });
  const now = new Date();
  const university = await factories.university();
  const user = await factories.user({
    universityId: university.id,
    verificationStatus: "DOMAIN_VERIFIED",
  });
  await factories.consentRecord({ userId: user.id, policyVersion: CONSENT_POLICY_VERSION });
  const unit = await factories.organizerUnit({ contactUserId: user.id, status: "APPROVED" });
  await db.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: user.id, role: "LEAD" },
  });
  const competition = await factories.competition({
    organizerUnitId: unit.id,
    createdById: user.id,
    status: "PUBLISHED",
    // Hết hạn đăng ký để không hiện ra ở trang Tạo đội của các test khác dùng chung CSDL.
    registrationDeadline: new Date(now.getTime() - DAY_MS),
  });
  const { token } = await createSession(db, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "Playwright",
    now,
  });
  await page.context().addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL }]);
  return competition.id;
}

async function openCreateTeam(page: Page) {
  const competition = {
    id: randomUUID(),
    title: "Cuộc thi thử",
    slug: "cuoc-thi-thu",
    status: "PUBLISHED",
    registrationDeadline: new Date(Date.now() + 20 * DAY_MS).toISOString(),
    organizerUnit: { name: "Đơn vị thử", university: { code: "DUT" } },
    interSchoolRequirement: { minTeamSize: 3, maxTeamSize: 5, minUniversities: 2 },
    councilRequired: false,
  };
  await page.route("**/api/v1/competitions?*", (route) =>
    route.fulfill({
      json: { data: [competition], meta: { page: 1, size: 100, total: 1, totalPages: 1 } },
    }),
  );
  await page.goto("/teams/new");
}

/** Mở biểu mẫu, gửi khi còn sai và trả về ô phải nhận con trỏ. */
const FORMS = [
  {
    name: "tạo đề tài nghiên cứu",
    submit: async (page: Page) => {
      await page.goto("/research/new");
      await button(page, "Tạo bản nháp").click();
      return main(page).getByLabel(/^Tên đề tài/);
    },
  },
  {
    name: "đồ án PBL",
    submit: async (page: Page) => {
      await page.goto("/me");
      await main(page)
        .getByRole("button", { name: /Thêm đồ án/ })
        .first()
        .click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Thêm đồ án", exact: true }).click();
      return dialog.getByLabel(/Tên đồ án/);
    },
  },
  {
    name: "tạo đội",
    submit: async (page: Page) => {
      await openCreateTeam(page);
      await main(page)
        .getByRole("button", { name: /^Tạo đội/ })
        .click();
      return main(page).getByLabel(/^Tên đội/);
    },
  },
  {
    name: "mời cố vấn",
    submit: async (page: Page, competitionId: string) => {
      await page.goto(`/organizer/competitions/${competitionId}/mentoring`);
      const emails = main(page).getByLabel("Mời Cố vấn bằng email");
      await emails.fill("sai-email");
      await button(page, "Gửi lời mời").click();
      return emails;
    },
  },
  {
    name: "thuyết minh đề tài, lỗi do máy chủ trả về",
    submit: async (page: Page) => {
      await page.goto("/research/new");
      await main(page)
        .getByLabel(/^Tên đề tài/)
        .fill("Đề tài thử con trỏ");
      await main(page)
        .getByLabel(/^Tóm tắt/)
        .fill("Tóm tắt thử.");
      await button(page, "Tạo bản nháp").click();
      await expect(page).toHaveURL(/\/research\/[0-9a-f-]{36}$/);
      const question = main(page).getByLabel(/^Câu hỏi nghiên cứu/);
      await question.fill("Câu hỏi thử");
      await page.route("**/api/v1/research-projects/*", (route) =>
        route.request().method() === "GET"
          ? route.fallback()
          : route.fulfill({
              status: 400,
              json: {
                statusCode: 400,
                errorCode: "VALIDATION_ERROR",
                message: "Dữ liệu chưa hợp lệ.",
                hint: "Sửa các ô được đánh dấu rồi gửi lại.",
                details: {
                  fields: [{ field: "question", message: "Câu hỏi còn quá ngắn." }],
                },
              },
            }),
      );
      await button(page, "Lưu bản nháp").click();
      return question;
    },
  },
] as const;

for (const form of FORMS) {
  test(`${form.name}: gửi sai thì con trỏ tới ô sai đầu tiên`, async ({ page, baseURL }) => {
    await withDb(async (db) => {
      const competitionId = await signIn(db, page, baseURL!);
      const field = await form.submit(page, competitionId);
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(field).toBeFocused();
    });
  });
}

const toast = (page: Page) => page.getByTestId("error-toast");

/** Mở hồ sơ và cho lần đổi công tắc kế tiếp thất bại theo `fail`; trả về vị trí khối nội dung đầu trang. */
async function failProfileSwitch(page: Page, fail: (route: Route) => Promise<void>) {
  await page.route(/\/api\/v1\/me(\/.*)?$/, (route) =>
    route.request().method() === "GET" ? route.fallback() : fail(route),
  );
  await page.goto("/me");
  const heading = main(page).getByRole("heading").first();
  const top = async () => (await heading.boundingBox())?.y;
  const before = await top();
  await main(page).getByRole("switch").first().click();
  return { before, top };
}

const rateLimited = (seconds: number) => (route: Route) =>
  route.fulfill({
    status: 429,
    json: {
      statusCode: 429,
      errorCode: "RATE_LIMITED",
      message: "Thao tác quá nhanh.",
      hint: `Thử lại sau ${seconds} giây.`,
      details: { retryAfterSeconds: seconds },
    },
  });

test("thao tác quá nhanh: báo nổi và không đẩy trang", async ({ page, baseURL }, info) => {
  await withDb(async (db) => {
    await signIn(db, page, baseURL!);
    const { before, top } = await failProfileSwitch(page, rateLimited(20));
    await expect(toast(page)).toContainText("Thao tác quá nhanh.");
    await expect(toast(page)).toBeInViewport({ ratio: 1 });
    expect(await top(), "trang không được xê dịch").toBe(before);
    await expect(page.locator("[aria-live=polite]").filter({ has: toast(page) })).toHaveCount(1);
    await expectNoWcagViolations(page, info);
  });
});

test("thông báo nổi đếm ngược rồi tự ẩn, dừng khi đang rê chuột", async ({ page, baseURL }) => {
  await withDb(async (db) => {
    await signIn(db, page, baseURL!);
    await failProfileSwitch(page, rateLimited(9));
    await expect(toast(page)).toContainText("Thử lại sau 7 giây.", { timeout: 6_000 });
    await toast(page).hover();
    await expect(toast(page)).toContainText("Bạn có thể thử lại ngay.", { timeout: 12_000 });
    await page.waitForTimeout(3_000);
    await expect(toast(page), "đang rê chuột thì chưa ẩn").toBeVisible();
    await page.mouse.move(5, 5);
    await expect(toast(page)).toHaveCount(0, { timeout: 8_000 });
  });
});

test("mất mạng: báo nổi, đóng bằng bàn phím thì con trỏ về chỗ cũ, lỗi lặp lại vẫn hiện", async ({
  page,
  baseURL,
}) => {
  await withDb(async (db) => {
    await signIn(db, page, baseURL!);
    await failProfileSwitch(page, (route) => route.abort());
    const toggle = main(page).getByRole("switch").first();
    await expect(toast(page)).toContainText("Kiểm tra kết nối mạng rồi thử lại.");
    await toggle.focus();
    await toast(page).getByRole("button", { name: "Đóng thông báo" }).focus();
    await page.keyboard.press("Enter");
    await expect(toast(page)).toHaveCount(0);
    await expect(toggle).toBeFocused();
    await toggle.click();
    await expect(toast(page)).toBeVisible();
  });
});

test("lỗi cần xử lý và lỗi phải chờ lâu vẫn nằm tại chỗ", async ({ page, baseURL }) => {
  await withDb(async (db) => {
    await signIn(db, page, baseURL!);
    await failProfileSwitch(page, rateLimited(3600));
    await expect(main(page).getByText("Thao tác quá nhanh.")).toBeVisible();
    await expect(toast(page)).toHaveCount(0);
  });
});

test("tạo đội quá nhanh: biểu mẫu không xê dịch và giữ nội dung", async ({ page, baseURL }) => {
  await withDb(async (db) => {
    await signIn(db, page, baseURL!);
    await page.route("**/api/v1/teams", (route) =>
      route.request().method() === "POST" ? rateLimited(20)(route) : route.fallback(),
    );
    await openCreateTeam(page);
    const name = main(page).getByLabel(/^Tên đội/);
    await name.fill("Đội thử thông báo nổi");
    const submit = main(page).getByRole("button", { name: /^Tạo đội/ });
    // Đưa nút ra giữa màn hình: ở mép dưới, thanh điều hướng che nút nên cú bấm sẽ cuộn trang.
    await submit.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const before = await submit.boundingBox();
    await submit.click();
    await expect(toast(page)).toBeVisible();
    await expect(submit).toBeEnabled();
    expect((await submit.boundingBox())?.y).toBe(before?.y);
    await expect(name).toHaveValue("Đội thử thông báo nổi");
  });
});
