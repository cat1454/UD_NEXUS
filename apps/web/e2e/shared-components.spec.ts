// Kiểm thử trình duyệt cho component dùng chung của T-038 trên /design-system:
// - Đồng hồ đếm ngược đọc được bằng trình đọc màn hình (role="timer" có câu tiếng Việt đầy đủ đơn vị,
//   vùng aria-live="polite" chỉ phát thông báo khi chạm mốc 30 giây cuối, không đọc từng giây).
// - Hộp thoại khóa focus Tab/Shift+Tab bên trong, nhấn Esc đóng và trả focus về nút mở, đạt WCAG 2.2 AA (axe) ngay khi đang mở.
// - Hộp thoại không thể hoàn tác ưu tiên focus nút Hủy và có nhãn xác nhận rõ hậu quả.
// - Thông báo lỗi có role="alert", hint, correlationId và nút Thử lại hoạt động.
import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

test.beforeEach(async ({ page }) => {
  await page.goto("/design-system");
  await expect(
    page.getByRole("heading", { level: 1, name: "Design system UD_NEXUS" }),
  ).toBeVisible();
});

test("CountdownTimer đọc rõ đơn vị qua role=timer và chỉ cập nhật aria-live=polite khi qua mốc 30 giây", async ({
  page,
}) => {
  await expect(
    page.getByRole("timer").filter({ hasText: "Hạn đăng ký: còn 5 ngày 4 giờ 12 phút" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("timer")
      .filter({ hasText: "Hạn nộp bài: Cảnh báo sắp hết hạn, còn 2 ngày 5 giờ 12 phút" }),
  ).toBeVisible();
  await expect(
    page.getByRole("timer").filter({ hasText: "Hạn nộp vòng 1: Đã hết hạn" }),
  ).toBeVisible();

  // Bấm "Chạy thử 33 giây cuối" rồi theo dõi đồng hồ phiên đếm qua 32 -> 31 -> 30 -> 29 giây:
  // thẻ <time> đổi mỗi giây nhưng vùng aria-live="polite" chỉ được đổi đúng 1 lần tại mốc 30 giây cuối.
  const sessionSection = page.locator("#dong-ho").locator("xpath=..").locator("[data-milestone]");
  const liveContainer = sessionSection.nth(2);
  await expect(liveContainer.locator("time")).toHaveText(/^Còn 01:1[0-5]$/);

  // Đồng hồ phiên nhận focus bàn phím để người dùng trình đọc màn hình chủ động nghe thời gian còn lại.
  const sessionTimer = liveContainer.getByRole("timer");
  await expect(sessionTimer).toHaveAttribute("tabindex", "0");
  await expect(sessionTimer).toContainText("Phiên thảo luận: còn 1 phút");

  await page.getByRole("button", { name: "Chạy thử 33 giây cuối" }).click();
  await expect(liveContainer.locator("time")).toHaveText(/^Còn 00:3[1-3]$/);

  const recordedAnnouncements = await liveContainer.evaluate(async (container) => {
    const liveNode = container.querySelector('[aria-live="polite"]');
    const timeNode = container.querySelector("time");
    if (!liveNode || !timeNode) throw new Error("Thiếu vùng aria-live hoặc thẻ time.");

    const mutations: string[] = [];
    const seenVisualTicks = new Set<string>([timeNode.textContent ?? ""]);

    const observer = new MutationObserver(() => {
      mutations.push(liveNode.textContent ?? "");
    });
    observer.observe(liveNode, { childList: true, characterData: true, subtree: true });

    const deadline = Date.now() + 5_500;
    while (Date.now() < deadline) {
      const currentVisual = timeNode.textContent ?? "";
      seenVisualTicks.add(currentVisual);
      if (currentVisual === "Còn 00:29") break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    observer.disconnect();
    return {
      visualTickCount: seenVisualTicks.size,
      mutations,
    };
  });

  expect(recordedAnnouncements.visualTickCount).toBeGreaterThanOrEqual(3);
  expect(recordedAnnouncements.mutations).toEqual(["Phiên thảo luận: Cảnh báo, còn 30 giây cuối"]);
});

test.describe("CountdownTimer chạy trọn phiên (tua nhanh bằng đồng hồ giả của Playwright)", () => {
  // Cài đồng hồ giả trước khi tải lại trang để Date.now/setInterval của đồng hồ phiên do test điều khiển,
  // nhờ đó kiểm tra trọn 75 giây hoặc 33 giây mà không phải chờ thật.
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await page.reload();
    await expect(sessionTimerContainer(page).locator("time")).toHaveText("Còn 01:15");
  });

  function sessionTimerContainer(page: Page) {
    return page.locator("#dong-ho").locator("xpath=..").locator("[data-milestone]").nth(2);
  }

  async function startRecordingAnnouncements(page: Page) {
    await sessionTimerContainer(page).evaluate((container) => {
      const liveNode = container.querySelector('[aria-live="polite"]');
      if (!liveNode) throw new Error("Thiếu vùng aria-live.");
      const recorded: string[] = [];
      (window as unknown as { __announcements: string[] }).__announcements = recorded;
      new MutationObserver(() => {
        const text = liveNode.textContent ?? "";
        if (recorded.at(-1) !== text) recorded.push(text);
      }).observe(liveNode, { childList: true, characterData: true, subtree: true });
    });
  }

  // Tua từng giây (mỗi lần một vòng gọi riêng) để React kịp kết xuất mọi trạng thái trung gian.
  async function advanceSeconds(page: Page, seconds: number) {
    for (let i = 0; i < seconds; i += 1) {
      await page.clock.runFor(1000);
    }
  }

  function recordedAnnouncements(page: Page) {
    return page.evaluate(
      () => (window as unknown as { __announcements: string[] }).__announcements,
    );
  }

  test("chạy trọn 75 giây: chỉ thông báo mốc 1 phút, 30 giây, 10 giây và hết giờ", async ({
    page,
  }) => {
    const container = sessionTimerContainer(page);
    await startRecordingAnnouncements(page);

    await advanceSeconds(page, 15);
    await expect(container.locator("time")).toHaveText("Còn 01:00");
    await expect(container).toHaveAttribute("data-tone", "warning");

    await advanceSeconds(page, 61);
    await expect(container.locator("time")).toHaveText("Đã hết giờ");
    await expect(container.getByRole("timer")).toContainText("Phiên thảo luận: Đã hết giờ");

    expect(await recordedAnnouncements(page)).toEqual([
      "Phiên thảo luận: Cảnh báo, còn 1 phút",
      "Phiên thảo luận: Cảnh báo, còn 30 giây cuối",
      "Phiên thảo luận: Cảnh báo, còn 10 giây cuối",
      "Phiên thảo luận: Đã hết giờ",
    ]);
  });

  test("chạy trọn 33 giây cuối: chỉ thông báo mốc 30 giây, 10 giây và hết giờ", async ({
    page,
  }) => {
    const container = sessionTimerContainer(page);

    // Bấm nút làm đồng hồ nhảy 75 -> 33 giây (mốc "còn 1 phút" được phát ngay lúc bấm);
    // chỉ ghi các thông báo phát ra trong lúc đếm từ 33 giây về 0.
    await page.getByRole("button", { name: "Chạy thử 33 giây cuối" }).click();
    await expect(container.locator("time")).toHaveText("Còn 00:33");
    await expect(container.locator('[aria-live="polite"]')).toHaveText(
      "Phiên thảo luận: Cảnh báo, còn 1 phút",
    );
    await startRecordingAnnouncements(page);

    await advanceSeconds(page, 34);
    await expect(container.locator("time")).toHaveText("Đã hết giờ");

    expect(await recordedAnnouncements(page)).toEqual([
      "Phiên thảo luận: Cảnh báo, còn 30 giây cuối",
      "Phiên thảo luận: Cảnh báo, còn 10 giây cuối",
      "Phiên thảo luận: Đã hết giờ",
    ]);
  });

  test("đã hết giờ vẫn chạy lại được từ 75 giây và đếm tiếp", async ({ page }) => {
    const container = sessionTimerContainer(page);

    await advanceSeconds(page, 76);
    await expect(container.locator("time")).toHaveText("Đã hết giờ");

    await page.getByRole("button", { name: "Chạy lại từ 75 giây" }).click();
    await expect(container.locator("time")).toHaveText("Còn 01:15");
    await expect(container).toHaveAttribute("data-tone", "normal");

    await advanceSeconds(page, 5);
    await expect(container.locator("time")).toHaveText("Còn 01:10");
  });
});

test("Dialog khóa focus Tab/Shift+Tab, đóng bằng Esc, trả focus về nút mở và đạt axe khi đang mở", async ({
  page,
}, testInfo) => {
  const openButton = page.getByRole("button", { name: "Mở hộp thoại ghi chú đội" });
  await openButton.scrollIntoViewIfNeeded();
  await openButton.focus();
  await openButton.click();

  const dialog = page.getByRole("dialog", { name: "Cập nhật ghi chú tuyển thành viên" });
  await expect(dialog).toBeVisible();

  // Kiểm WCAG 2.2 AA bằng axe ngay khi hộp thoại modal đang mở trên màn hình
  await expectNoWcagViolations(page, testInfo);

  const closeBtn = dialog.getByRole("button", { name: "Đóng hộp thoại" });
  const input = dialog.getByRole("textbox", { name: "Mảng chuyên môn đang tìm" });
  const cancelBtn = dialog.getByRole("button", { name: "Hủy" });
  const saveBtn = dialog.getByRole("button", { name: "Lưu ghi chú" });

  await expect(closeBtn).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(input).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(cancelBtn).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(saveBtn).toBeFocused();

  // Từ phần tử cuối nhấn Tab phải vòng lại phần tử đầu bên trong hộp thoại
  await page.keyboard.press("Tab");
  await expect(closeBtn).toBeFocused();

  // Từ phần tử đầu nhấn Shift+Tab phải vòng về phần tử cuối
  await page.keyboard.press("Shift+Tab");
  await expect(saveBtn).toBeFocused();

  // Nhấn Esc đóng hộp thoại và trả focus về đúng nút mở ban đầu
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(openButton).toBeFocused();
});

test("ConfirmDialog không thể hoàn tác đặt focus ban đầu vào nút Hủy, đạt axe và trả focus sau xác nhận", async ({
  page,
}, testInfo) => {
  const trigger = page.getByRole("button", { name: "Mở hộp thoại khóa bảng điểm" });
  await trigger.scrollIntoViewIfNeeded();
  await trigger.focus();
  await trigger.click();

  const dialog = page.getByRole("dialog", { name: "Khóa bảng điểm vòng 1?" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Thao tác này không thể hoàn tác sau khi thực hiện.");
  await expect(dialog.getByRole("button", { name: "Hủy" })).toBeFocused();

  await expectNoWcagViolations(page, testInfo);

  await dialog.getByRole("button", { name: "Khóa bảng điểm vòng 1" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Đã khóa bảng điểm vòng 1.")).toBeVisible();
  await expect(trigger).toBeFocused();
});

test("ErrorAlert hiển thị hint, correlationId và xử lý nút Thử lại", async ({ page }) => {
  const alert = page
    .getByRole("region", { name: "Thông báo lỗi kèm hướng dẫn" })
    .getByRole("alert");
  await expect(alert).toContainText("Không tải được danh sách đội dự thi");
  await expect(alert).toContainText("Thử lại sau ít phút.");
  await expect(alert).toContainText("0b7c1f7e-3c55-4d0e-9f53-6a4c0e2f9d11");

  await alert.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByText("Đã gửi yêu cầu thử lại lần thứ 1.")).toBeVisible();
});
