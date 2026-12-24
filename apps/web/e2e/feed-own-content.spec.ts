// Bảng tin (SC-04, SC-17, T-127): khách chỉ nhận trích đoạn, báo cáo góp ý và xóa bài của mình trên CSDL thật.
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { expectNoWcagViolations } from "./axe";
import { expect, randomUUID, test } from "./m3-student";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng");

/** Bài có toàn văn dài hơn trích đoạn, kèm một góp ý của người khác. */
async function seedPost(authorId: string | null) {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    const factory = createTestFactories(db);
    const commenter = await factory.user({ systemRole: "STUDENT" });
    const author = authorId ?? (await factory.user({ systemRole: "STUDENT" })).id;
    const marker = randomUUID().slice(0, 8);
    const tail = `Phần cuối ${marker}`;
    const post = await db.feedPost.create({
      data: {
        authorId: author,
        source: "DIRECT",
        body: `Ý tưởng ${marker} ${"đo chất lượng nước ".repeat(13)}${tail}`,
      },
    });
    const [alias, commentAlias] = [`Sóng ${marker}`, `Gió ${marker}`];
    await db.feedAlias.createMany({
      data: [
        { postId: post.id, userId: author, alias },
        { postId: post.id, userId: commenter.id, alias: commentAlias },
      ],
    });
    const comment = await db.feedComment.create({
      data: {
        postId: post.id,
        authorId: commenter.id,
        directionTag: "RISK",
        body: `Góp ý ${marker}`,
      },
    });
    return { postId: post.id, commentId: comment.id, marker, tail, alias, commentAlias };
  } finally {
    await db.$disconnect();
  }
}

test("Khách chỉ nhận trích đoạn, không có toàn văn trong phản hồi API", async ({ page }) => {
  const seeded = await seedPost(null);
  const response = page.waitForResponse((r) => r.url().includes("/api/v1/feed/posts?"));
  await page.goto("/feed");
  const body = await (await response).text();
  expect(body).toContain(seeded.marker);
  expect(body).not.toContain(seeded.tail);
  await expect(page.getByText(`Ý tưởng ${seeded.marker}`)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Đăng nhập để đọc đủ và góp ý" }).first(),
  ).toBeVisible();
});

test("Khách bấm vào Phiên ghép đội thì tới trang đăng nhập, không gặp trang 404", async ({
  page,
}) => {
  await page.goto("/feed");
  await page
    .getByRole("main")
    .getByRole("link", { name: /^(Đăng ký|Xem Phiên ghép đội)$/ })
    .click();
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fdrop$/);
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Không tìm thấy nội dung");
});

test("Báo cáo góp ý của người khác tạo báo cáo FEED_COMMENT", async ({
  page,
  studentId,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const seeded = await seedPost(null);
  await page.goto("/feed");
  const row = page.getByRole("listitem").filter({ hasText: seeded.tail });
  await row.getByRole("button", { name: /^Góp ý \d+$/ }).click();
  await row.getByRole("button", { name: `Báo cáo góp ý của ${seeded.commentAlias}` }).click();
  const dialog = page.getByRole("dialog", { name: "Báo cáo góp ý" });
  await expect(dialog.getByText(`Góp ý ${seeded.marker}`)).toBeVisible();
  await expectNoWcagViolations(page, testInfo);
  await dialog.getByRole("button", { name: "Gửi báo cáo" }).click();
  await expect(page.getByText(`Đã gửi báo cáo góp ý của ${seeded.commentAlias}`)).toBeVisible();
  // Bài của người khác thì không có nút xóa.
  await expect(row.getByRole("button", { name: "Xóa bài của tôi" })).toHaveCount(0);

  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    expect(
      await db.moderationReport.count({
        where: { reporterId: studentId, targetType: "FEED_COMMENT", targetId: seeded.commentId },
      }),
    ).toBe(1);
  } finally {
    await db.$disconnect();
  }
});

test("Chủ bài xóa bài sau khi xác nhận", async ({ page, studentId }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const seeded = await seedPost(studentId);
  await page.goto("/feed");
  const row = page.getByRole("listitem").filter({ hasText: seeded.tail });
  await row.getByRole("button", { name: /^Góp ý \d+$/ }).click();
  await row.getByRole("button", { name: "Xóa bài của tôi" }).click();
  const dialog = page.getByRole("dialog", { name: "Xóa bài này?" });
  await expect(dialog).toBeVisible();
  await expectNoWcagViolations(page, testInfo);
  await dialog.getByRole("button", { name: "Giữ lại" }).click();
  await expect(row).toBeVisible();

  await row.getByRole("button", { name: "Xóa bài của tôi" }).click();
  await dialog.getByRole("button", { name: "Xóa bài" }).click();
  await expect(page.getByText("Đã xóa bài của bạn.")).toBeVisible();
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Bảng tin" }).first()).toBeVisible();
  await expect(page.getByText(seeded.tail)).toHaveCount(0);
});
