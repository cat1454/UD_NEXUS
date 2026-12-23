// Trang công khai có nội dung ngay trong HTML máy chủ trả về (T-504). Test tắt JavaScript nên chỉ thấy phần
// máy chủ dựng; phần tải lại ở trình duyệt do các spec của từng trang kiểm.
import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL thử nghiệm riêng");

const DAY_MS = 86_400_000;

async function withDatabase<T>(
  run: (db: ReturnType<typeof createPrismaClient>) => Promise<T>,
): Promise<T> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Thiếu DATABASE_URL cho E2E");
  const db = createPrismaClient(url);
  try {
    return await run(db);
  } finally {
    await db.$disconnect();
  }
}

test.describe("HTML máy chủ trả về", () => {
  test.use({ javaScriptEnabled: false });

  test("cổng cuộc thi và trang chi tiết có tên cuộc thi, không lộ bản nháp", async ({ page }) => {
    const suffix = randomUUID();
    const [published, draft] = await withDatabase(async (db) => {
      const factory = createTestFactories(db);
      const unit = await factory.organizerUnit({ status: "APPROVED" });
      const base = {
        organizerUnitId: unit.id,
        createdById: unit.contactUserId,
        registrationDeadline: new Date(Date.now() + DAY_MS),
      };
      return [
        await factory.competition({
          ...base,
          slug: `t504-${suffix}`,
          title: `Cuộc thi ${suffix}`,
          status: "PUBLISHED",
        }),
        await factory.competition({
          ...base,
          slug: `t504-nhap-${suffix}`,
          title: `Bản nháp ${suffix}`,
          status: "DRAFT",
        }),
      ];
    });

    await page.goto(`/competitions?keyword=${suffix}`);
    await expect(page.getByRole("link", { name: published.title }).first()).toBeVisible();
    expect(await page.content()).not.toContain(draft.title);

    // Phải thấy được chứ không chỉ có trong HTML: khung chờ stream sẽ giấu nội dung tới khi script chạy.
    await page.goto(`/competitions/${published.slug}`);
    await expect(page.getByRole("heading", { level: 1, name: published.title })).toBeVisible();
    const hidden = await page.request.get(`/competitions/${draft.slug}`);
    expect(await hidden.text()).not.toContain(draft.title);
  });

  test("Bảng tin của khách có trích đoạn, không có phần còn lại của bài", async ({ page }) => {
    const opening = `Mở đầu ${randomUUID()}`;
    const ending = `Phần cuối ${randomUUID()}`;
    await withDatabase(async (db) => {
      const author = await createTestFactories(db).user({ systemRole: "STUDENT" });
      const post = await db.feedPost.create({
        data: {
          authorId: author.id,
          source: "DIRECT",
          body: `${opening} ${"nội dung ".repeat(15)}${ending}`,
        },
      });
      await db.feedAlias.create({
        data: { postId: post.id, userId: author.id, alias: `Sóng ${post.id.slice(-8)}` },
      });
    });

    await page.goto("/feed");
    await expect(page.getByText(opening)).toBeVisible();
    expect(await page.content()).not.toContain(ending);
  });

  test("trang Đăng nhập có sẵn nút Google", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Đăng nhập với Google" })).toBeVisible();
  });
});

test("khách mở Đăng nhập và Chi tiết cuộc thi không gọi API-04 nên không có lỗi 401", async ({
  page,
}) => {
  const sessionCalls: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/v1/auth/session")
      sessionCalls.push(request.url());
  });
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Đăng nhập với Google" })).toBeEnabled();
  await page.waitForLoadState("networkidle");
  await page.goto("/competitions/khong-co-cuoc-thi-nay");
  await page.waitForLoadState("networkidle");
  expect(sessionCalls).toEqual([]);
});

test("Bảng tin và Cổng cuộc thi khớp giữa máy chủ và trình duyệt", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  for (const path of ["/feed", "/competitions", "/login"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(problems).toEqual([]);
});
