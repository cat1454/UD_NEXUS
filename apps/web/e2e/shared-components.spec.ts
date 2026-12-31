// Kiểm thử trình duyệt cho component dùng chung của T-038 trên /design-system:
// - Đồng hồ đếm ngược tách ô số ngày/giờ/phút, 4 sắc thái rõ nền + biểu tượng, 60 giây cuối có vòng tiến độ co dần
//   (tắt chuyển động khi prefers-reduced-motion), thẻ hết hạn có badge + nút hành động tiếp theo, và aria-live chỉ đọc theo mốc.
// - Hộp thoại khóa focus Tab/Shift+Tab bên trong, nhấn Esc đóng và trả focus về nút mở, đạt WCAG 2.2 AA (axe) ngay khi đang mở.
// - Hộp thoại khóa bảng điểm có icon cảnh báo ở tiêu đề, in đậm hậu quả, ưu tiên focus nút Hủy và ghi rõ nút "Khóa bảng điểm".
// - Thông báo lỗi có role="alert", hint, correlationId và nút Thử lại hoạt động.
import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

// Mốc giờ giả cố định cho nhóm test tua nhanh CountdownTimer. pauseAt() chỉ tua tới, nên khoảng đệm
// phải lớn hơn độ trễ thật giữa install() và pauseAt() khi worker bận, nếu không sẽ lỗi
// "Cannot fast-forward to the past". Đệm lớn vô hại: đồng hồ dừng trước khi tải lại trang, và
// demo khởi tạo từ mốc giờ máy chủ cố định nên vẫn hiện 60 giây.
const CLOCK_START = Date.parse("2026-12-14T05:00:00.000Z");
const CLOCK_PAUSE_DELAY_MS = 60_000;

test.beforeEach(async ({ page }) => {
  await page.goto("/design-system");
  await expect(
    page.getByRole("heading", { level: 1, name: "Design system UD_NEXUS" }),
  ).toBeVisible();
});

test("CountdownTimer hiển thị 4 trạng thái trực quan, tắt hiệu ứng vòng 60s khi reduced-motion và chỉ báo mốc 30 giây", async ({
  page,
}) => {
  const countdownCards = page.locator("#dong-ho").locator("xpath=..").locator("[data-milestone]");
  await expect(countdownCards).toHaveCount(4);

  // 1. Trạng thái bình thường (>= 72 giờ): nền xám, 3 ô ngày/giờ/phút tách riêng
  const normalCard = countdownCards.nth(0);
  await expect(normalCard).toHaveAttribute("data-tone", "normal");
  await expect(normalCard).toContainText("Còn hạn");
  await expect(normalCard.locator('[data-countdown-segment="ngày"]')).toContainText("05");
  await expect(normalCard.locator('[data-countdown-segment="giờ"]')).toContainText("04");
  await expect(normalCard.locator('[data-countdown-segment="phút"]')).toContainText("12");
  await expect(
    page.getByRole("timer").filter({ hasText: "Hạn đăng ký: còn 5 ngày 4 giờ 12 phút" }),
  ).toBeVisible();

  // 2. Trạng thái dưới 72 giờ: nền vàng cam, badge "Dưới 72 giờ", hiện rõ chữ "Còn" làm tiền tố thời gian
  const warningCard = countdownCards.nth(1);
  await expect(warningCard).toHaveAttribute("data-tone", "warning");
  await expect(warningCard).toContainText("Dưới 72 giờ");
  await expect(warningCard).toContainText("Còn");
  await expect(warningCard.locator('[data-countdown-segment="ngày"]')).toContainText("02");
  await expect(
    page
      .getByRole("timer")
      .filter({ hasText: "Hạn nộp bài: Cảnh báo sắp hết hạn, còn 2 ngày 5 giờ 12 phút" }),
  ).toBeVisible();

  // Kiểm huy hiệu trạng thái trên cả 4 thẻ: bo 4 px (rounded-sm) và không viền (design-system.md §11)
  const badgeStyles = await countdownCards.locator("[data-countdown-badge]").evaluateAll((badges) =>
    badges.map((badge) => {
      const style = getComputedStyle(badge);
      return { radius: style.borderRadius, borderWidth: style.borderTopWidth };
    }),
  );
  expect(badgeStyles).toEqual([
    { radius: "4px", borderWidth: "0px" },
    { radius: "4px", borderWidth: "0px" },
    { radius: "4px", borderWidth: "0px" },
    { radius: "4px", borderWidth: "0px" },
  ]);

  // 3. Trạng thái 60 giây cuối: nền đỏ, hiện tiền tố "Còn" trước số giây, vòng tiến độ co dần, tắt transition khi prefers-reduced-motion
  const liveContainer = countdownCards.nth(2);
  await expect(liveContainer).toHaveAttribute("data-tone", "critical");
  await expect(liveContainer).toContainText("60 giây cuối");
  await expect(liveContainer).toContainText(/Còn\s*\d+\s*giây/);
  const ringProgress = liveContainer.locator("[data-countdown-ring-progress]");
  await expect(ringProgress).toBeVisible();

  await page.emulateMedia({ reducedMotion: "reduce" });
  const reducedMotionStyle = await ringProgress.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      property: style.transitionProperty,
      duration: style.transitionDuration,
    };
  });
  expect(reducedMotionStyle).toEqual({ property: "none", duration: "0s" });
  await page.emulateMedia({ reducedMotion: "no-preference" });

  const sessionTimer = liveContainer.getByRole("timer");
  await expect(sessionTimer).toHaveAttribute("tabindex", "0");

  // 4. Trạng thái đã hết hạn: thẻ làm mờ, badge "Đã hết hạn" và nút hành động tiếp theo "Xem kết quả"
  const expiredCard = countdownCards.nth(3);
  await expect(expiredCard).toHaveAttribute("data-tone", "expired");
  await expect(expiredCard).toContainText("Đã hết hạn");
  await expect(
    page.getByRole("timer").filter({ hasText: "Cuộc thi tuần 7: Đã hết hạn" }),
  ).toBeVisible();
  await expiredCard.getByRole("button", { name: "Xem kết quả" }).click();
  await expect(page.getByText("Đang mở kết quả công bố của Cuộc thi tuần 7.")).toBeVisible();

  // Bấm "Thử 33 giây cuối" và theo dõi đếm qua 32 -> 31 -> 30 -> 29 giây:
  // vòng tiến độ co dần mỗi giây nhưng aria-live="polite" chỉ phát đúng 1 lần tại mốc 30 giây cuối.
  await page.getByRole("button", { name: "Thử 33 giây cuối" }).click();
  await expect(liveContainer.locator("time")).toHaveText(/^3[1-3]$/);

  const recordedAnnouncements = await liveContainer.evaluate(async (container) => {
    const liveNode = container.querySelector('[aria-live="polite"]');
    const timeNode = container.querySelector("time");
    const arcNode = container.querySelector("[data-countdown-ring-progress]");
    if (!liveNode || !timeNode || !arcNode) {
      throw new Error("Thiếu vùng aria-live, thẻ time hoặc vòng tiến độ.");
    }

    const initialOffset = Number(arcNode.getAttribute("stroke-dashoffset") ?? "0");
    const mutations: string[] = [];
    const seenVisualTicks = new Set<string>([timeNode.textContent?.trim() ?? ""]);

    const observer = new MutationObserver(() => {
      mutations.push(liveNode.textContent ?? "");
    });
    observer.observe(liveNode, { childList: true, characterData: true, subtree: true });

    const deadline = Date.now() + 5_500;
    while (Date.now() < deadline) {
      const currentVisual = timeNode.textContent?.trim() ?? "";
      seenVisualTicks.add(currentVisual);
      if (currentVisual === "29") break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    observer.disconnect();
    const finalOffset = Number(arcNode.getAttribute("stroke-dashoffset") ?? "0");
    return {
      visualTickCount: seenVisualTicks.size,
      ringShrank: finalOffset > initialOffset,
      mutations,
    };
  });

  expect(recordedAnnouncements.visualTickCount).toBeGreaterThanOrEqual(3);
  expect(recordedAnnouncements.ringShrank).toBe(true);
  expect(recordedAnnouncements.mutations).toEqual(["Phiên thảo luận: Cảnh báo, còn 30 giây cuối"]);
});

test.describe("CountdownTimer chạy trọn phiên (tua nhanh bằng đồng hồ giả của Playwright)", () => {
  test.beforeEach(async ({ page }) => {
    // install() để đồng hồ giả vẫn trôi theo giờ thật: khi máy tải nặng (nhiều worker), vài giây thật
    // chen giữa các bước làm lệch số giây. Dừng hẳn đồng hồ để chỉ runFor() mới làm thời gian trôi.
    await page.clock.install({ time: CLOCK_START });
    await page.clock.pauseAt(CLOCK_START + CLOCK_PAUSE_DELAY_MS);
    await page.reload();
    await expect(sessionTimerContainer(page).locator("time")).toHaveText("60");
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

  test("chạy trọn 75 giây: chuyển từ ô phút/giây sang vòng 60s đỏ và phát đúng 4 mốc thông báo", async ({
    page,
  }) => {
    const container = sessionTimerContainer(page);
    await page.getByRole("button", { name: "Thử từ 75 giây" }).click();
    await expect(container).toHaveAttribute("data-tone", "normal");
    await expect(container.locator('[data-countdown-segment="phút"]')).toContainText("01");
    await expect(container.locator('[data-countdown-segment="giây"]')).toContainText("15");

    // Giữ focus trên role="timer" suốt quá trình chuyển trạng thái normal -> critical -> expired
    const timer = container.getByRole("timer");
    await timer.focus();
    await expect(timer).toBeFocused();

    await startRecordingAnnouncements(page);

    await advanceSeconds(page, 15);
    await expect(container).toHaveAttribute("data-tone", "critical");
    await expect(container.locator("time")).toHaveText("60");
    await expect(timer).toBeFocused();

    await advanceSeconds(page, 61);
    await expect(container).toHaveAttribute("data-tone", "expired");
    await expect(container.locator("time")).toHaveText("Đã hết giờ");
    await expect(timer).toContainText("Phiên thảo luận: Đã hết giờ");
    await expect(timer).toBeFocused();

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

    await page.getByRole("button", { name: "Thử 33 giây cuối" }).click();
    await expect(container.locator("time")).toHaveText("33");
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

  test("đã hết giờ vẫn chạy lại được 60 giây và vòng tiến độ đếm tiếp", async ({ page }) => {
    const container = sessionTimerContainer(page);

    await advanceSeconds(page, 61);
    await expect(container.locator("time")).toHaveText("Đã hết giờ");

    await page.getByRole("button", { name: "Chạy lại 60 giây" }).click();
    await expect(container).toHaveAttribute("data-tone", "critical");
    await expect(container.locator("time")).toHaveText("60");

    await advanceSeconds(page, 5);
    await expect(container.locator("time")).toHaveText("55");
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

  await page.keyboard.press("Tab");
  await expect(closeBtn).toBeFocused();

  await page.keyboard.press("Shift+Tab");
  await expect(saveBtn).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(openButton).toBeFocused();
});

test("ConfirmDialog khóa bảng điểm có icon cảnh báo, in đậm hậu quả, đặt focus nút Hủy và đạt axe", async ({
  page,
}, testInfo) => {
  const trigger = page.getByRole("button", { name: "Mở hộp thoại khóa bảng điểm" });
  await trigger.scrollIntoViewIfNeeded();
  await trigger.focus();
  await trigger.click();

  const dialog = page.getByRole("dialog", { name: "Khóa bảng điểm?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-confirm-icon="alert"]')).toBeVisible();
  await expect(dialog.locator("strong")).toHaveText("không ai sửa được điểm");
  await expect(dialog.getByRole("button", { name: "Hủy" })).toBeFocused();

  await expectNoWcagViolations(page, testInfo);

  // Kiểm vòng khóa focus giữa hai nút Hủy <-> Khóa bảng điểm
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Khóa bảng điểm" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Hủy" })).toBeFocused();

  await dialog.getByRole("button", { name: "Khóa bảng điểm" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Đã khóa bảng điểm.")).toBeVisible();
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
