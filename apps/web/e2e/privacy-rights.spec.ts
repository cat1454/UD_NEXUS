import { ACCOUNT_DELETION_CONFIRM_TEXT, CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient, processAccountDeletion } from "@ud-nexus/db";
import type { Page, TestInfo } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";
import { expect, test } from "./m3-student";

// T-187 (SC-07): chạy với API và PostgreSQL thử nghiệm thật.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng");

const DAY_MS = 24 * 60 * 60 * 1000;

async function withDb<T>(
  run: (db: ReturnType<typeof createPrismaClient>) => Promise<T>,
): Promise<T> {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    return await run(db);
  } finally {
    await db.$disconnect();
  }
}

function grantAll(userId: string) {
  return withDb((db) =>
    db.consentRecord.createMany({
      data: ["CORE_PROCESSING", "CHAT_HISTORY"].map((purpose) => ({
        userId,
        purpose,
        policyVersion: CONSENT_POLICY_VERSION,
        grantedAt: new Date(),
      })),
      skipDuplicates: true,
    }),
  );
}

/** Nới khung cao bằng cả trang để thanh trên và thanh dưới không che dở nút khi axe đo vùng chạm. */
async function expectAccessible(page: Page, testInfo: TestInfo) {
  const viewport = page.viewportSize()!;
  const { height, width } = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    width: document.documentElement.scrollWidth,
  }));
  expect(width).toBeLessThanOrEqual(viewport.width);
  await page.setViewportSize({ width: viewport.width, height: Math.max(height, viewport.height) });
  await expectNoWcagViolations(page, testInfo);
  await page.setViewportSize(viewport);
}

test("thu hồi rồi đồng ý lại từng mục đích, mục bắt buộc không có nút thu hồi", async ({
  page,
  studentId,
}, testInfo) => {
  await grantAll(studentId);
  await page.goto("/me/privacy");
  const consents = page.getByRole("region", { name: "Chấp thuận của bạn" });
  await expect(consents.getByRole("listitem")).toHaveCount(3);
  await expect(consents.getByText("Đang đồng ý")).toHaveCount(2);
  await expect(consents.getByRole("button", { name: /Hồ sơ và thông tin/ })).toHaveCount(0);

  const withdraw = consents.getByRole("button", { name: /^Thu hồi: Lưu tin nhắn/ });
  await expectAccessible(page, testInfo);
  await withdraw.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("không đăng ký Phiên ghép đội");
  await expectNoWcagViolations(page, testInfo);
  await dialog.getByRole("button", { name: "Thu hồi chấp thuận" }).click();
  await expect(consents.getByRole("status")).toContainText("Đã thu hồi: Lưu tin nhắn");
  await expect(consents.getByText("Đã thu hồi", { exact: true })).toBeVisible();

  await consents.getByRole("button", { name: /^Đồng ý: Lưu tin nhắn/ }).click();
  await expect(consents.getByRole("status")).toContainText("Đã đồng ý: Lưu tin nhắn");
  await expect(consents.getByText("Đang đồng ý")).toHaveCount(2);
});

test("yêu cầu bản sao, xong thì hiện liên kết tải kèm hạn", async ({
  page,
  studentId,
}, testInfo) => {
  await page.goto("/me/privacy");
  const copy = page.getByRole("region", { name: "Bản sao dữ liệu" });
  await copy.getByRole("button", { name: "Yêu cầu bản sao" }).click();
  await expect(copy.getByText("Đang xử lý")).toBeVisible();
  await expect(copy.getByRole("button")).toHaveCount(0);

  // Worker không chạy trong E2E nên ghi kết quả của nó thẳng vào CSDL.
  await withDb((db) =>
    db.dataRequest.updateMany({
      where: { userId: studentId, kind: "EXPORT" },
      data: {
        status: "DONE",
        processedAt: new Date(),
        exportFileKey: `data-exports/${studentId}.json`,
        exportExpiresAt: new Date(Date.now() + 7 * DAY_MS),
      },
    }),
  );
  const download = copy.getByRole("link", { name: "Tải bản sao" });
  await expect(download).toBeVisible({ timeout: 15_000 });
  await expect(download).toHaveAttribute("href", /download=true&expires=\d+&signature=/);
  await expect(copy.getByText(/^Tải được tới/)).toBeVisible();
  await expectAccessible(page, testInfo);

  await withDb((db) =>
    db.dataRequest.updateMany({
      where: { userId: studentId, kind: "EXPORT" },
      data: { exportFileKey: null, exportExpiresAt: new Date(Date.now() - DAY_MS) },
    }),
  );
  await page.reload();
  await expect(copy.getByText("Tệp đã hết hạn")).toBeVisible();
  await expect(copy.getByRole("button", { name: "Yêu cầu bản sao" })).toBeVisible();
});

test("xóa tài khoản phải gõ đúng cụm từ, nêu rõ phần ẩn danh hóa, xong thì bị đăng xuất", async ({
  page,
  studentId,
}, testInfo) => {
  await page.goto("/me/privacy");
  const deletion = page.getByRole("region", { name: "Xóa tài khoản" });
  await deletion.getByRole("button", { name: "Yêu cầu xóa tài khoản…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Hủy" })).toBeFocused();
  await expect(dialog).toContainText("Bị xóa hoặc ẩn danh hóa");
  await expect(dialog).toContainText("Giữ lại, không còn tên bạn");
  const confirmText = dialog.getByRole("textbox");
  await confirmText.fill("xóa tài khoản");
  const submit = dialog.getByRole("button", { name: "Xóa tài khoản của tôi" });
  await submit.click();
  await expect(dialog).toContainText(`Gõ đúng "${ACCOUNT_DELETION_CONFIRM_TEXT}"`);
  await expectNoWcagViolations(page, testInfo);
  const requests = () =>
    withDb((db) => db.dataRequest.findMany({ where: { userId: studentId, kind: "DELETE" } }));
  expect(await requests()).toHaveLength(0);

  await confirmText.fill(ACCOUNT_DELETION_CONFIRM_TEXT);
  await submit.click();
  await expect(deletion.getByRole("status")).toContainText("Đã nhận yêu cầu xóa");
  const [request] = await requests();
  await withDb((db) => processAccountDeletion(db, request!.id, new Date(), String));
  await expect(page.getByRole("heading", { name: "Tài khoản đã được xóa" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("link", { name: "Về trang chủ" }).click();
  await expect(page.getByRole("link", { name: "Đăng nhập" }).first()).toBeVisible();
});

test("khách được đưa tới đăng nhập, người đã đăng nhập mở được từ trang chính sách", async ({
  page,
  studentId,
}) => {
  expect(studentId).toBeTruthy();
  await page.goto("/privacy");
  await page.getByRole("link", { name: "Mở Quyền dữ liệu" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Quyền dữ liệu cá nhân");
  await page.context().clearCookies();
  await page.goto("/me/privacy");
  await expect(page).toHaveURL(/\/login\?returnTo=/);
});
