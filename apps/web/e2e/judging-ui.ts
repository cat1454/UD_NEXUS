import { expect, type Page } from "@playwright/test";

/** Tiêu chí mặc định của biểu mẫu tạo cuộc thi, dùng chung cho các ca chấm điểm. */
export const CRITERIA_NAMES = ["Tính khả thi", "Đổi mới sáng tạo", "Tác động xã hội"] as const;

/** Giám khảo mở bài, cho mọi tiêu chí cùng một mức điểm rồi lưu nháp và khóa phiếu. */
export async function scoreAndLockThroughUi(
  page: Page,
  assignmentId: string,
  scoreLabel: string,
  commentText: string,
) {
  await page.goto(`/judge/assignments/${assignmentId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Bài dự thi" })).toBeVisible();

  for (const criterionName of CRITERIA_NAMES) {
    await page
      .getByRole("group", { name: `Điểm cho ${criterionName}` })
      .getByRole("button", { name: scoreLabel })
      .click();
  }

  const sheet = page.getByRole("region", { name: "Phiếu chấm điểm", exact: true });
  await sheet.getByLabel("Nhận xét chung").fill(commentText);
  await sheet.getByRole("button", { name: "Lưu điểm nháp" }).click();
  await expect(sheet.getByRole("status")).toContainText("Bản nháp điểm đã được lưu");

  await sheet.getByRole("button", { name: "Nộp và khóa điểm" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Khóa bảng điểm" }).click();
  await expect(page.getByText("Đã khóa", { exact: true })).toBeVisible();

  await expect(sheet.getByRole("button", { name: "Lưu điểm nháp" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(sheet.getByLabel("Nhận xét chung")).toBeDisabled();
}

export const councilPanel = (page: Page) =>
  page.getByRole("region", { name: "Xét duyệt Hội đồng" });

/** Màn hình kết quả tải lại trang sau mỗi lần lưu khi có Hội đồng; chờ xong rồi mới thao tác tiếp. */
export async function andReload(page: Page, act: () => Promise<void>) {
  await Promise.all([page.waitForEvent("load"), act()]);
  await expect(councilPanel(page)).toBeVisible();
}
