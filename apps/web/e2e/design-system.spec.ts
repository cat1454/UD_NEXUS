// Trang mẫu component (T-037): WCAG 2.2 AA bằng axe, vùng bấm ≥ 24×24 px, focus nhìn thấy, bố cục
// 375 px, 1024 px cảm ứng và 1280 px.
import { expect, test } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

const TARGET_MIN_PX = 24;

test.beforeEach(async ({ page }) => {
  await page.goto("/design-system");
  await expect(
    page.getByRole("heading", { level: 1, name: "Design system UD_NEXUS" }),
  ).toBeVisible();
});

test("không có lỗi WCAG 2.2 AA theo axe", async ({ page }, testInfo) => {
  await expectNoWcagViolations(page, testInfo);
});

test("mọi nút, liên kết, ô nhập, ô chọn đang hiển thị có vùng bấm ≥ 24×24 px", async ({ page }) => {
  const small = await page.locator("button, a[href], input, select").evaluateAll(
    (elements, min) =>
      elements
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return {
            text: (el.textContent ?? "").trim().slice(0, 40),
            w: rect.width,
            h: rect.height,
          };
        })
        .filter((box) => box.w < min || box.h < min),
    TARGET_MIN_PX,
  );
  expect(small).toEqual([]);
});

test("focus bằng bàn phím luôn có vòng 3 px màu focus", async ({ page }) => {
  const focusRing = () =>
    page.evaluate(() => {
      const style = getComputedStyle(document.activeElement as Element);
      return `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`;
    });
  for (let step = 0; step < 8; step += 1) {
    await page.keyboard.press("Tab");
    // Nút có hiệu ứng chuyển màu 120 ms (cả màu viền focus), nên chờ tới khi ổn định.
    await expect.poll(focusRing).toBe("solid 3px rgb(1, 85, 174)");
  }
});

test("không cuộn ngang; bảng đổi thành thẻ dưới 768 px", async ({ page }, testInfo) => {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  const name = "Đội đăng ký cuộc thi Hackathon Đà Nẵng Xanh 2027";
  const table = page.getByRole("table", { name });
  // Vùng cuộn của bảng và bản thẻ cùng tên (mỗi lúc chỉ một bản hiển thị); bản thẻ là region không có bảng.
  const cards = page.getByRole("region", { name }).filter({ hasNot: page.getByRole("table") });
  if (testInfo.project.name === "chromium-mobile") {
    await expect(table).toBeHidden();
    await expect(cards).toBeVisible();
  } else {
    await expect(table).toBeVisible();
    await expect(cards).toBeHidden();
  }
});

test("Card có href: nút con nằm trên lớp phủ liên kết, bấm nút không mở thẻ", async ({ page }) => {
  const button = page.getByRole("button", { name: "Lưu cuộc thi" });
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  if (box === null) throw new Error("Không tìm thấy vùng của nút trong thẻ.");
  const hit = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x, y)?.closest("button, a")?.tagName ?? null,
    [box.x + box.width / 2, box.y + box.height / 2] as const,
  );
  expect(hit).toBe("BUTTON");

  await button.click();
  await expect(page).toHaveURL(/\/design-system$/);
});

test("bộ đếm ký tự của TextField cập nhật sau khi reset form", async ({ page }) => {
  const input = page.getByRole("textbox", { name: "Nhận định viết sẵn" });
  const defaultValue = await input.inputValue();
  const counter = page.getByText(/^\d+\/250 ký tự$/);

  await input.fill("abc");
  await expect(counter).toHaveText("3/250 ký tự");

  await page.getByRole("button", { name: "Khôi phục giá trị ban đầu" }).click();
  await expect(input).toHaveValue(defaultValue);
  await expect(counter).toHaveText(`${defaultValue.length}/250 ký tự`);
});

test("SelectField chọn được giá trị bằng selectOption", async ({ page }) => {
  const select = page.getByLabel("Sắp xếp");
  await expect(select).toHaveValue("createdAt,desc");
  await select.selectOption("createdAt,asc");
  await expect(select).toHaveValue("createdAt,asc");
});

test("vùng bấm nút: thiết bị cảm ứng ≥ 44×44 px ở mọi bề rộng; dùng chuột thì nút nhỏ cao 32 px", async ({
  page,
}, testInfo) => {
  const sizes = await page.locator("button").evaluateAll((elements) =>
    elements
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return { text: (el.textContent ?? "").trim(), w: rect.width, h: rect.height };
      }),
  );
  const small = sizes.find((size) => size.text === "Nút nhỏ");
  expect(small).toBeDefined();
  const isTouch = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
  expect(isTouch).toBe(testInfo.project.use.hasTouch === true);
  if (isTouch) {
    expect(sizes.filter((size) => size.w < 44 || size.h < 44)).toEqual([]);
  } else {
    expect(small?.h).toBe(32);
  }
});
