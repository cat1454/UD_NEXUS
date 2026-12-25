import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolationsFullPage } from "./axe";

async function devLogin(page: Page, account: "sv-dut" | "sv-bi-khoa" | "btc") {
  await page.goto("/");
  const baseUrl = new URL(page.url());
  const response = await page.request.post("/api/v1/auth/dev-login", {
    data: { account, returnTo: "/me" },
    headers: { origin: baseUrl.origin },
  });
  expect(response.ok(), `dev-login cho ${account} phải thành công`).toBe(true);
}

async function expectNoHorizontalOverflow(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    scrollWidth,
    `tràn ngang: scrollWidth=${scrollWidth} > clientWidth=${clientWidth}`,
  ).toBeLessThanOrEqual(clientWidth);
}

test.describe("Hồ sơ năng lực SC-06 (/me)", () => {
  test("khách chưa đăng nhập vào /me bị chuyển hướng tới /login?returnTo=%2Fme", async ({
    context,
    page,
  }) => {
    await context.clearCookies();
    await page.goto("/me");
    await expect(page).toHaveURL(/\/login\?returnTo=(%2F|\/)me/);
  });

  test("sv-dut xem đầy đủ hồ sơ, huy hiệu xác thực, biểu đồ 4 trục mặc định riêng tư và bảng số liệu", async ({
    page,
  }, info) => {
    await devLogin(page, "sv-dut");
    await page.goto("/me");

    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { level: 1, name: "Sinh viên Bách khoa Mẫu" }),
    ).toBeVisible();
    await expect(main.getByText("Đã xác thực email trường")).toBeVisible();

    const axesSection = main.locator("section", {
      has: page.getByRole("heading", { level: 2, name: "Biểu đồ 4 trục tư duy" }),
    });
    await expect(axesSection).toBeVisible();
    await expect(axesSection.getByText("Đang riêng tư")).toBeVisible();
    await expect(axesSection.getByRole("table")).toBeAttached();
    await expect(axesSection.getByRole("columnheader", { name: "Trục tư duy" })).toBeAttached();

    const pblSection = main.locator("section", {
      has: page.getByRole("heading", { level: 2, name: /Đồ án học phần \(PBL\)/ }),
    });
    await expect(pblSection).toBeVisible();

    const achievementsSection = main.locator("section", {
      has: page.getByRole("heading", { level: 2, name: /Thành tích cuộc thi/ }),
    });
    await expect(achievementsSection).toBeVisible();

    const takeawaysSection = main.locator("section", {
      has: page.getByRole("heading", { level: 2, name: /Kho Thẻ tổng kết thảo luận/ }),
    });
    await expect(takeawaysSection).toBeVisible();

    const contactsSection = main.locator("section", {
      has: page.getByRole("heading", { level: 2, name: /Danh bạ/ }),
    });
    await expect(contactsSection).toBeVisible();

    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolationsFullPage(page, info);
  });

  test("sinh viên chưa xác thực mở được bước nhập email trường ngay từ hồ sơ", async ({
    page,
  }, info) => {
    await devLogin(page, "sv-dut");
    await page.route("**/api/v1/me", async (route) => {
      const response = await route.fetch();
      const profile = (await response.json()) as Record<string, unknown>;
      await route.fulfill({
        response,
        json: { ...profile, verificationStatus: "UNVERIFIED", schoolEmail: null },
      });
    });
    await page.goto("/me");
    await expect(page.getByText("Chưa xác thực email trường")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: info.outputPath("profile-unverified.png") });
    await page.getByRole("button", { name: "Xác thực email trường" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("textbox", { name: /email/i })).toBeVisible();
    await expectNoWcagViolationsFullPage(page, info);
  });

  test("cập nhật bio, readyForTeaming, axisChartPublic giữ nguyên sau reload rồi khôi phục", async ({
    page,
  }, info) => {
    // Chạy trên 1 project để tránh các worker khác ghi đè cùng bản ghi sv-dut song song.
    test.skip(
      info.project.name !== "chromium-desktop",
      "Chỉ chạy cập nhật bản ghi dùng chung trên desktop.",
    );

    await devLogin(page, "sv-dut");
    await page.goto("/me");

    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { level: 1, name: "Sinh viên Bách khoa Mẫu" }),
    ).toBeVisible();

    const profileBefore = await page.request.get("/api/v1/me");
    expect(profileBefore.ok()).toBe(true);
    const initial = (await profileBefore.json()) as {
      displayName: string;
      bio: string | null;
      readyForTeaming: boolean;
      axisChartPublic: boolean;
    };

    const sessionRes = await page.request.get("/api/v1/auth/session");
    const { csrfToken } = (await sessionRes.json()) as { csrfToken: string };

    const updatedBio = `Sinh viên Bách khoa thử nghiệm E2E ${Date.now()}`;

    try {
      // Bật/tắt readyForTeaming
      const readySwitch = main.getByRole("switch", {
        name: "Sẵn sàng ghép đội và nghiên cứu khoa học",
      });
      await readySwitch.click();
      await expect(readySwitch).toHaveAttribute("aria-checked", String(!initial.readyForTeaming));

      // Bật/tắt axisChartPublic
      const axesSection = main.locator("section", {
        has: page.getByRole("heading", { level: 2, name: "Biểu đồ 4 trục tư duy" }),
      });
      const axisSwitch = axesSection.getByRole("switch");
      await axisSwitch.click();
      await expect(axisSwitch).toHaveAttribute("aria-checked", String(!initial.axisChartPublic));

      // Sửa bio
      await main.getByRole("button", { name: "Sửa hồ sơ" }).click();
      await main.getByLabel("Giới thiệu ngắn").fill(updatedBio);
      await main.getByRole("button", { name: "Lưu hồ sơ" }).click();
      await expect(main.getByRole("button", { name: "Sửa hồ sơ" })).toBeVisible();
      await expect(main.getByText(updatedBio)).toBeVisible();

      // Reload xác nhận lưu bền vững
      await page.reload();
      await expect(page.getByText("Không tìm thấy nội dung")).toHaveCount(0);
      await expect(main.getByText(updatedBio)).toBeVisible();
      await expect(
        main.getByRole("switch", { name: "Sẵn sàng ghép đội và nghiên cứu khoa học" }),
      ).toHaveAttribute("aria-checked", String(!initial.readyForTeaming));
      await expect(
        main
          .locator("section", {
            has: page.getByRole("heading", { level: 2, name: "Biểu đồ 4 trục tư duy" }),
          })
          .getByRole("switch"),
      ).toHaveAttribute("aria-checked", String(!initial.axisChartPublic));
    } finally {
      // Khôi phục trạng thái sạch cho các lần chạy sau
      await page.request.patch("/api/v1/me/profile", {
        headers: { "x-csrf-token": csrfToken },
        data: {
          displayName: initial.displayName,
          bio: initial.bio,
          readyForTeaming: initial.readyForTeaming,
          axisChartPublic: initial.axisChartPublic,
        },
      });
    }
  });

  test("thêm, sửa, reload xác nhận và xóa đồ án PBL", async ({ page }, info) => {
    await devLogin(page, "sv-dut");
    await page.goto("/me");

    const main = page.getByRole("main");
    const pblSection = main.locator("section", {
      has: page.getByRole("heading", { level: 2, name: /Đồ án học phần \(PBL\)/ }),
    });
    await expect(pblSection).toBeVisible();

    const suffix = `${info.project.name}-${Date.now()}`;
    const originalTitle = `Đồ án E2E ${suffix}`;
    const editedTitle = `Đồ án E2E đã sửa ${suffix}`;

    // Thêm đồ án
    await pblSection.getByRole("button", { name: "+ Thêm đồ án", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Tên đồ án/).fill(originalTitle);
    await dialog.getByLabel("Môn học").fill("PBL4");
    await dialog.getByLabel("Học kỳ").fill("HK1");
    await dialog.getByLabel("Năm").fill("2026");
    await dialog.getByLabel("Tóm tắt nội dung").fill("Mô tả đồ án kiểm thử E2E.");
    await dialog.getByRole("button", { name: "Thêm đồ án" }).click();
    await expect(dialog).toBeHidden();

    const projectItem = pblSection.locator("li", { hasText: originalTitle });
    await expect(projectItem).toBeVisible();

    // Sửa đồ án
    await projectItem.getByRole("button", { name: "Sửa" }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Tên đồ án/).fill(editedTitle);
    await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
    await expect(dialog).toBeHidden();

    // Reload xác nhận tồn tại
    await page.reload();
    await expect(page.getByText("Không tìm thấy nội dung")).toHaveCount(0);
    const reloadedPblSection = main.locator("section", {
      has: page.getByRole("heading", { level: 2, name: /Đồ án học phần \(PBL\)/ }),
    });
    const editedItem = reloadedPblSection.locator("li", { hasText: editedTitle });
    await expect(editedItem).toBeVisible();

    // Xóa đồ án có xác nhận
    await editedItem.getByRole("button", { name: "Xóa" }).click();
    const confirmDialog = page.getByRole("dialog");
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole("button", { name: "Xóa đồ án" }).click();
    await expect(confirmDialog).toBeHidden();

    // Reload xác nhận đã biến mất
    await page.reload();
    await expect(page.getByText("Không tìm thấy nội dung")).toHaveCount(0);
    await expect(
      main
        .locator("section", {
          has: page.getByRole("heading", { level: 2, name: /Đồ án học phần \(PBL\)/ }),
        })
        .locator("li", { hasText: editedTitle }),
    ).toHaveCount(0);
  });

  test("btc (STAFF) tải được hồ sơ, ẩn hoàn toàn nút CRUD PBL / công tắc Thẻ tổng kết và vẫn sửa hồ sơ cơ bản", async ({
    page,
  }, info) => {
    test.skip(
      info.project.name !== "chromium-desktop",
      "Chỉ chạy cập nhật bản ghi dùng chung btc trên desktop.",
    );

    await devLogin(page, "btc");
    await page.goto("/me");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: "Cán bộ BTC Mẫu" })).toBeVisible();

    // Ẩn hoàn toàn các thao tác CRUD PBL và gợi ý thêm đồ án của STUDENT
    await expect(main.getByRole("button", { name: /\+ Thêm đồ án/ })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Sửa", exact: true })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Xóa", exact: true })).toHaveCount(0);

    // Ẩn công tắc isPublic Thẻ tổng kết
    const takeawaysSection = main.locator("section", {
      has: page.getByRole("heading", { level: 2, name: /Kho Thẻ tổng kết thảo luận/ }),
    });
    await expect(takeawaysSection.getByRole("switch")).toHaveCount(0);

    // Vẫn sửa được hồ sơ cơ bản (API-07) không lỗi 403/404
    const profileBefore = await page.request.get("/api/v1/me");
    expect(profileBefore.ok()).toBe(true);
    const initial = (await profileBefore.json()) as {
      displayName: string;
      bio: string | null;
      readyForTeaming: boolean;
      axisChartPublic: boolean;
    };
    const sessionRes = await page.request.get("/api/v1/auth/session");
    const { csrfToken } = (await sessionRes.json()) as { csrfToken: string };
    const updatedBio = `Ghi chú cán bộ BTC E2E ${Date.now()}`;

    try {
      await main.getByRole("button", { name: "Sửa hồ sơ" }).click();
      await main.getByLabel("Giới thiệu ngắn").fill(updatedBio);
      await main.getByRole("button", { name: "Lưu hồ sơ" }).click();
      await expect(main.getByRole("button", { name: "Sửa hồ sơ" })).toBeVisible();
      await expect(main.getByText(updatedBio)).toBeVisible();
      await expect(main.getByRole("alert")).toHaveCount(0);

      await page.reload();
      await expect(page.getByText("Không tìm thấy nội dung")).toHaveCount(0);
      await expect(main.getByText(updatedBio)).toBeVisible();
    } finally {
      await page.request.patch("/api/v1/me/profile", {
        headers: { "x-csrf-token": csrfToken },
        data: {
          displayName: initial.displayName,
          bio: initial.bio,
          readyForTeaming: initial.readyForTeaming,
          axisChartPublic: initial.axisChartPublic,
        },
      });
    }
  });

  test("đóng Dialog PBL và xác nhận xóa bằng Escape trả focus về nút mở, không rơi về BODY", async ({
    page,
  }, info) => {
    test.skip(
      info.project.name !== "chromium-desktop",
      "Kiểm tra focus bàn phím ổn định trên desktop.",
    );

    await devLogin(page, "sv-dut");
    await page.goto("/me");

    const main = page.getByRole("main");
    const pblSection = main.locator("section", {
      has: page.getByRole("heading", { level: 2, name: /Đồ án học phần \(PBL\)/ }),
    });
    const addButton = pblSection.getByRole("button", { name: "+ Thêm đồ án", exact: true });
    await addButton.focus();
    await addButton.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    const activeAfterPblEsc = await page.evaluate(() => ({
      tagName: document.activeElement?.tagName ?? "",
      text: document.activeElement?.textContent?.trim() ?? "",
    }));
    expect(activeAfterPblEsc.tagName).not.toBe("BODY");
    expect(activeAfterPblEsc.text).toContain("+ Thêm đồ án");

    // Tạo tạm 1 đồ án để kiểm tra ConfirmDialog Xóa + Escape
    const tempTitle = `Đồ án kiểm tra focus ${Date.now()}`;
    await addButton.click();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Tên đồ án/).fill(tempTitle);
    await dialog.getByRole("button", { name: "Thêm đồ án" }).click();
    await expect(dialog).toBeHidden();

    const item = pblSection.locator("li", { hasText: tempTitle });
    const deleteButton = item.getByRole("button", { name: "Xóa", exact: true });
    try {
      await deleteButton.focus();
      await deleteButton.click();
      const confirmDialog = page.getByRole("dialog");
      await expect(confirmDialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(confirmDialog).toBeHidden();

      const activeAfterConfirmEsc = await page.evaluate(() => ({
        tagName: document.activeElement?.tagName ?? "",
        text: document.activeElement?.textContent?.trim() ?? "",
      }));
      expect(activeAfterConfirmEsc.tagName).not.toBe("BODY");
      expect(activeAfterConfirmEsc.text).toBe("Xóa");
    } finally {
      await deleteButton.click();
      const confirmDialog = page.getByRole("dialog");
      await expect(confirmDialog).toBeVisible();
      await confirmDialog.getByRole("button", { name: "Xóa đồ án" }).click();
      await expect(confirmDialog).toBeHidden();
    }
  });

  test("sv-bi-khoa (SUSPENDED) nhận thông báo khóa tài khoản rõ ràng (403 ACCOUNT_SUSPENDED)", async ({
    page,
  }) => {
    await devLogin(page, "sv-bi-khoa");
    await page.goto("/me");

    const main = page.getByRole("main");
    const alert = main.getByRole("alert");
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("Tài khoản đang bị đình chỉ");
    await expectNoHorizontalOverflow(page);
  });

  test("responsive không tràn ngang ở 5 mốc 320, 375, 768, 1024, 1280 với chuỗi dài và linkUrl >= 120 ký tự", async ({
    page,
  }, info) => {
    test.skip(
      info.project.name !== "chromium-desktop",
      "Chạy ma trận 5 mốc viewport trên 1 project để tránh tạo bản ghi trùng song song.",
    );

    await devLogin(page, "sv-dut");
    await page.goto("/me");
    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { level: 1, name: "Sinh viên Bách khoa Mẫu" }),
    ).toBeVisible();

    const longUnbrokenTitle = `DoAnPblChuoiVietLienSieuDai_${"X".repeat(90)}_${Date.now()}`;
    const longUnbrokenSummary = `TomTatChuoiVietLienKhongKhoangTrang_${"Y".repeat(120)}`;
    const longUrl = `https://github.com/ud-nexus/long-repository-path-verification/${"segment-".repeat(12)}end`;
    expect(longUrl.length).toBeGreaterThanOrEqual(120);

    const pblSection = main.locator("section", {
      has: page.getByRole("heading", { level: 2, name: /Đồ án học phần \(PBL\)/ }),
    });
    await pblSection.getByRole("button", { name: "+ Thêm đồ án", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Tên đồ án/).fill(longUnbrokenTitle);
    await dialog.getByLabel("Tóm tắt nội dung").fill(longUnbrokenSummary);
    await dialog.getByLabel(/Đường dẫn sản phẩm/).fill(longUrl);
    await dialog.getByRole("button", { name: "Thêm đồ án" }).click();
    await expect(dialog).toBeHidden();

    const createdItem = pblSection.locator("li", { hasText: longUnbrokenTitle });
    await expect(createdItem).toBeVisible();

    const viewports = [
      { width: 320, height: 640 },
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1280, height: 800 },
    ] as const;

    try {
      for (const viewport of viewports) {
        await page.setViewportSize(viewport);
        await expectNoHorizontalOverflow(page);
      }

      // Kiểm tra tràn ngang khi mở Dialog Sửa PBL với dữ liệu dài ở cả 5 mốc
      await createdItem.getByRole("button", { name: "Sửa", exact: true }).click();
      await expect(dialog).toBeVisible();
      for (const viewport of viewports) {
        await page.setViewportSize(viewport);
        await expectNoHorizontalOverflow(page);
      }
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    } finally {
      await createdItem.getByRole("button", { name: "Xóa", exact: true }).click();
      const confirmDialog = page.getByRole("dialog");
      await expect(confirmDialog).toBeVisible();
      await confirmDialog.getByRole("button", { name: "Xóa đồ án" }).click();
      await expect(confirmDialog).toBeHidden();
    }
  });
});
