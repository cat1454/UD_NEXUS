import type { Page } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";

import { expectNoWcagViolations } from "./axe";
import { expect, test } from "./m3-student";

// T-523: bốn lỗi tìm thấy khi quét các màn của sinh viên; axe không bắt được lỗi nào.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng");

const LONG_NAME = "Nguyễn Hoàng Minh Khôi Nguyên";
const HEADER_ONE_ROW_PX = 72;
const LINE_PX = 24;

async function updateStudent(
  id: string,
  data: { fullName: string } | { verificationStatus: "UNVERIFIED"; universityId: null },
) {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    await db.user.update({ where: { id }, data });
  } finally {
    await db.$disconnect();
  }
}

/** Các cặp mục cạnh nhau trên thanh trên bị đè, tính theo khung chữ nhật nhìn thấy. */
async function headerOverlaps(page: Page): Promise<string[]> {
  return page
    .getByRole("banner")
    .locator("a, button")
    .evaluateAll((items) => {
      const boxes = items
        .map((item) => ({
          name: (item.getAttribute("aria-label") ?? item.textContent ?? "").trim().slice(0, 24),
          box: item.getBoundingClientRect(),
        }))
        .filter(({ box }) => box.width > 0 && box.height > 0)
        .sort((a, b) => a.box.left - b.box.left);
      return boxes.slice(1).flatMap((item, index) => {
        const previous = boxes[index]!;
        return previous.box.right > item.box.left + 1 ? [`${previous.name} × ${item.name}`] : [];
      });
    });
}

test("thanh trên của sinh viên nằm một hàng, không mục nào đè nhau từ 768 px (T-523)", async ({
  page,
  studentId,
}, info) => {
  test.skip(info.project.name === "chromium-mobile", "Test tự đổi bề rộng, chỉ xét từ 768 px");
  await updateStudent(studentId, { fullName: LONG_NAME });
  await page.goto("/teams");
  const header = page.getByRole("banner");
  await expect(header.getByRole("button", { name: /Tài khoản/ })).toBeVisible();

  for (const width of [768, 800, 831, 832, 900, 1023, 1024, 1060, 1100, 1279, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(async () => (await header.boundingBox())!.height, { message: `cao ở ${width} px` })
      .toBeLessThanOrEqual(HEADER_ONE_ROW_PX);
    expect(await headerOverlaps(page), `đè nhau ở ${width} px`).toEqual([]);
  }
  // Tải lại để linh vật đứng yên ở khung mới; lúc đang chạy tới chỗ, axe báo nhầm vùng chạm bị che.
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.reload();
  await expect(header.getByRole("button", { name: /Tài khoản/ })).toBeVisible();
  await expectNoWcagViolations(page, info);
});

test("trang lời mời trên điện thoại không bóp tên và email thành cột hẹp (T-523)", async ({
  page,
  studentId,
}, info) => {
  test.skip(info.project.name !== "chromium-mobile", "Chỉ xét bề rộng điện thoại");
  await updateStudent(studentId, { fullName: LONG_NAME });
  await page.route("**/api/v1/invitations/loi-moi-mau", (route) =>
    route.fulfill({
      json: {
        kind: "JUDGE",
        targetName: "UDN Hackathon 2026",
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
    }),
  );
  await page.goto("/invitations/loi-moi-mau");
  const label = page.getByText("Đang đăng nhập bằng");
  for (const width of [320, 360, 375, 412]) {
    await page.setViewportSize({ width, height: 812 });
    await expect(label).toBeVisible();
    expect((await label.boundingBox())!.height, `ở ${width} px`).toBeLessThanOrEqual(LINE_PX);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  }
});

test("đường dẫn lời mời thiếu ký tự báo dễ hiểu và chỉ cách xử lý (T-523)", async ({
  page,
  studentId,
}, info) => {
  expect(studentId).toBeTruthy();
  await page.goto("/invitations/thieu-ky-tu");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 1, name: "Lời mời này không còn hiệu lực" }),
  ).toBeVisible();
  await expect(main).toContainText("đường dẫn bị thiếu ký tự");
  await expect(main).not.toContainText("details");
  await expectNoWcagViolations(page, info);
});

test("gửi mã OTP xong thì con trỏ nằm trong ô nhập mã, gửi lại cũng vậy (T-523)", async ({
  page,
  studentId,
}) => {
  await updateStudent(studentId, { verificationStatus: "UNVERIFIED", universityId: null });
  await page.route("**/api/v1/me/school-email/request-otp", (route) =>
    route.fulfill({
      json: { schoolEmail: "sv@vku.udn.vn", expiresInSeconds: 300, resendAfterSeconds: 1 },
    }),
  );
  await page.goto("/teams");
  await page.getByRole("button", { name: "Xác minh ngay" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: /Email trường/ }).fill("sv@vku.udn.vn");
  await dialog.getByRole("button", { name: "Gửi mã OTP" }).press("Enter");
  const code = dialog.getByRole("textbox", { name: /Mã OTP 6 số/ });
  await expect(code).toBeFocused();

  await page.keyboard.type("123");
  const resend = dialog.getByRole("button", { name: "Gửi lại mã OTP" });
  await expect(resend).toBeEnabled();
  await resend.press("Enter");
  await expect(code).toHaveValue("");
  await expect(code).toBeFocused();
});
