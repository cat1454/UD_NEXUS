// Thẻ mô tả, robots.txt, sitemap.xml và trang lỗi (T-505).
import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { expectNoWcagViolations } from "./axe";

const DAY_MS = 86_400_000;

async function seedCompetition(status: "PUBLISHED" | "DRAFT") {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Thiếu DATABASE_URL cho E2E");
  const db = createPrismaClient(url);
  try {
    const factory = createTestFactories(db);
    const unit = await factory.organizerUnit({ status: "APPROVED" });
    return await factory.competition({
      organizerUnitId: unit.id,
      createdById: unit.contactUserId,
      slug: `t505-${randomUUID()}`,
      title: `Cuộc thi ${randomUUID().slice(0, 8)}`,
      status,
      registrationDeadline: new Date(Date.now() + DAY_MS),
    });
  } finally {
    await db.$disconnect();
  }
}

test.describe("cuộc thi trong CSDL", () => {
  test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL thử nghiệm riêng");

  test("cuộc thi đã công bố có tiêu đề, mô tả, địa chỉ chuẩn riêng và nằm trong sitemap", async ({
    page,
    baseURL,
  }) => {
    const competition = await seedCompetition("PUBLISHED");
    const address = `${baseURL}/competitions/${competition.slug}`;

    await page.goto(`/competitions/${competition.slug}`);
    await expect(page).toHaveTitle(`${competition.title} · UD_NEXUS`);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      new RegExp(competition.title),
    );
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
      "content",
      competition.title,
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", address);

    const sitemap = await page.request.get("/sitemap.xml");
    expect(await sitemap.text()).toContain(`<loc>${address}</loc>`);
  });

  test("bản nháp giữ tên chung và không vào sitemap", async ({ page }) => {
    const draft = await seedCompetition("DRAFT");

    const detail = await page.request.get(`/competitions/${draft.slug}`);
    const html = await detail.text();
    expect(html).toContain("<title>Chi tiết cuộc thi · UD_NEXUS</title>");
    expect(html).not.toContain(draft.title);

    const sitemap = await page.request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    expect(await sitemap.text()).not.toContain(draft.slug);
  });
});

test("mỗi trang công khai có mô tả riêng và địa chỉ chuẩn không kèm bộ lọc", async ({
  page,
  baseURL,
}) => {
  const descriptions = new Set<string>();
  const paths = ["/", "/competitions", "/feed", "/login", "/partners", "/privacy"];
  for (const path of paths) {
    await page.goto(`${path}?nguon=e2e`);
    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(new URL(canonical ?? "").href).toBe(new URL(path, baseURL).href);
    descriptions.add(
      (await page.locator('meta[name="description"]').getAttribute("content")) ?? "",
    );
  }
  expect(descriptions.size).toBe(paths.length);
});

test("robots.txt chặn trang riêng tư và chỉ tới sitemap", async ({ page, baseURL }) => {
  const robots = await (await page.request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /invitations/");
  expect(robots).toContain("Disallow: /admin");
  expect(robots).toContain(`Sitemap: ${baseURL}/sitemap.xml`);
});

test("trang lỗi giữ khung điều hướng, đạt axe và Thử lại hiện lại nội dung", async ({
  page,
}, info) => {
  // Dữ liệu sai cấu trúc làm Bảng tin lỗi khi vẽ, giống một lỗi thật ở trình duyệt.
  let broken = true;
  await page.route("**/api/v1/feed/posts?**", (route) =>
    route.fulfill({
      json: {
        data: broken ? [null] : [],
        meta: { page: 1, size: 20, totalItems: 0, totalPages: 1 },
      },
    }),
  );
  await page.goto("/feed");

  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert.getByRole("heading", { name: "Trang này đang gặp lỗi" })).toBeVisible();
  await expect(alert).not.toContainText("null");
  await expect(page.getByRole("navigation").first()).toBeAttached();
  await expectNoWcagViolations(page, info);
  await info.attach("trang-loi", { body: await page.screenshot(), contentType: "image/png" });

  broken = false;
  await alert.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Bảng tin" })).toBeVisible();
  await expect(alert).toHaveCount(0);
});
