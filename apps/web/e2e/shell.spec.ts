import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import type { Viewer } from "../components/shell/navigation";
import { expectNoWcagViolations } from "./axe";

const primary = (page: Page) => page.getByRole("navigation", { name: "Điều hướng chính" });
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}
test("khách không thấy chức năng riêng, bỏ qua điều hướng bằng bàn phím", async ({ page }) => {
  await page.goto("/");
  await expect(primary(page).getByRole("link")).toHaveCount(
    page.viewportSize()!.width < 768 ? 3 : 4,
  );
  await expect(primary(page).getByRole("link", { name: "Trang chủ" })).toHaveAttribute("href", "/");
  await expect(page.getByRole("banner").getByRole("link", { name: "Đăng nhập" })).toBeVisible();
  await expect(page.locator("summary")).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Bỏ qua điều hướng" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test("khách bấm nút Trang chủ từ cổng Cuộc thi để về /", async ({ page }) => {
  await page.goto("/competitions");
  await primary(page).getByRole("link", { name: "Trang chủ" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "UD_NEXUS" })).toBeVisible();
});
test("sinh viên đổi giữa ghép đội và bảng tin", async ({ page }, info) => {
  await page.goto("/design-system/shell");
  const nav = primary(page);
  const small = page.viewportSize()!.width < 768;
  await expect(nav.getByRole("link")).toHaveCount(5);
  await expect(page.getByRole("banner").getByRole("link", { name: "Thông báo" })).toBeVisible();
  await nav.getByRole("link", { name: small ? "Ghép đội" : "Phiên ghép đội" }).click();
  await expect(page.getByRole("heading", { name: "Phiên ghép đội" })).toBeVisible();
  await nav.getByRole("link", { name: "Bảng tin" }).click();
  await expect(page.getByRole("heading", { name: "Bảng tin" })).toBeVisible();
  await expect(nav.locator("[aria-current]")).toHaveCount(1);
  if (small) {
    await expect(nav.locator("[aria-current]")).toHaveCSS("border-top-width", "3px");
    for (const link of await nav.getByRole("link").all()) {
      const box = await link.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.width).toBeGreaterThanOrEqual(44);
    }
  }
  await fits(page);
  await expectNoWcagViolations(page, info);
});
test("đổi không gian bằng bàn phím, đóng bằng Escape, thanh bên từ lg", async ({ page }, info) => {
  await page.goto("/design-system/shell");
  const toggle = page.locator("summary");
  await toggle.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("navigation", { name: "Không gian làm việc" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await menu.getByRole("link", { name: "Giám khảo" }).click();
  await expect(page.getByRole("heading", { name: "Bài được phân công" })).toBeVisible();
  const nav = primary(page);
  const box = await nav.boundingBox();
  const main = await page.getByRole("main").boundingBox();
  if (page.viewportSize()!.width >= 1024) expect(box!.x + box!.width).toBeLessThanOrEqual(main!.x);
  await fits(page);
  await expectNoWcagViolations(page, info);
});
test("biên breakpoint và nhãn dài không gây cuộn ngang", async ({ page }) => {
  await page.goto("/design-system/shell?path=/admin/units");
  for (const width of [320, 375, 767, 768, 1023, 1024, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    // Dưới 768 px là thanh dưới; từ 1024 px là thanh bên dính theo màn hình.
    const isSticky = width < 768 || width >= 1024;
    await expect(primary(page)).toHaveCSS("position", isSticky ? "sticky" : "static");
    await fits(page);
  }
});

test("khách không thể chọn không gian riêng bằng đường dẫn", async ({ page }) => {
  for (const path of ["/admin", "/organizer", "/teams"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Không tìm thấy nội dung" })).toBeVisible();
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.locator("summary")).toHaveCount(0);
  }
});

test("mục chưa có màn hình báo chưa mở thay vì 404, đường dẫn lạ vẫn 404", async ({ page }) => {
  await page.goto("/");
  const nav = primary(page);
  // Bảng tin đã có màn hình riêng (#360): khách đọc trích đoạn, không còn báo "chưa mở".
  await nav.getByRole("link", { name: "Bảng tin" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Bảng tin" })).toBeAttached();
  await expect(page.getByText("Bạn đang xem bản rút gọn")).toBeVisible();
  await expect(page.getByText("Chức năng này chưa mở.")).toHaveCount(0);
  // Cuộc thi đã có màn hình riêng (T-041), không còn báo "chưa mở".
  await nav.getByRole("link", { name: "Cuộc thi" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Cổng thông tin cuộc thi" }),
  ).toBeVisible();
  await expect(page.getByText("Chức năng này chưa mở.")).toHaveCount(0);
  // Đăng nhập đã có màn hình riêng (T-040), không còn báo "chưa mở".
  await page.getByRole("banner").getByRole("link", { name: "Đăng nhập" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Đăng nhập vào UD_NEXUS" }),
  ).toBeVisible();
  await expect(page.getByText("Chức năng này chưa mở.")).toHaveCount(0);
  for (const path of ["/khong-co", "/competitions/slug-sai-ky-tu!"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Không tìm thấy nội dung" })).toBeVisible();
  }
});

test("Back và bấm liên kết đều lấy lại quyền từ máy chủ cho khung", async ({ page }) => {
  await page.goto("/");
  await primary(page).getByRole("link", { name: "Cuộc thi" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Cổng thông tin cuộc thi" }),
  ).toBeVisible();
  // Back lấy trang từ bản lưu của router, không gọi máy chủ; chỉ lượt tải lại của khung mới gọi.
  const refreshed = page.waitForRequest(
    (request) => request.headers()["rsc"] === "1" && new URL(request.url()).pathname === "/",
  );
  await page.goBack();
  await refreshed;
  await expect(page.getByRole("heading", { name: "UD_NEXUS" })).toBeVisible();
});

/** `router.refresh()` đánh dấu "refetch" ở gốc cây route; điều hướng thường thì không có ở gốc. */
function isShellRefresh(request: Request): boolean {
  const headers = request.headers();
  const tree = headers["next-router-state-tree"];
  if (headers["rsc"] !== "1" || tree === undefined) return false;
  return (JSON.parse(decodeURIComponent(tree)) as unknown[])[3] === "refetch";
}

// Lượt tải lại giả lập có thể còn dở khi test xong; gỡ route để nó không làm hỏng test đã đạt.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

/** Bấm liên kết rồi chờ khung tải lại xong, để lượt giữ sau đó chỉ giữ đúng lần tải lại kế tiếp. */
async function clickAndSettle(page: Page, link: Locator) {
  const settled = page.waitForResponse((response) => isShellRefresh(response.request()));
  await link.click();
  await (await settled).finished();
}

/**
 * E2E chạy không có CSDL nên giả lập grant bằng cách sửa `viewer` trong lượt tải lại
 * của khung. `hold()` giữ các lượt tải lại sau đó, hàm nó trả về thả chúng ra.
 */
async function mockRefreshedViewer(page: Page, granted: Viewer) {
  let viewer: Viewer | null = granted;
  let gate = Promise.resolve();
  await page.route("**/*", async (route) => {
    if (!isShellRefresh(route.request())) return route.continue();
    const released = gate;
    const response = await route.fetch();
    const body = (await response.text()).replaceAll(
      '"viewer":null',
      `"viewer":${JSON.stringify(viewer)}`,
    );
    await released;
    // Khung có thể đã bỏ lượt tải lại này khi người dùng chuyển tiếp.
    await route.fulfill({ response, body }).catch(() => undefined);
  });
  return {
    hold(next: Viewer | null) {
      viewer = next;
      let release!: () => void;
      gate = new Promise((resolve) => (release = resolve));
      return release;
    },
  };
}

const organizer: Viewer = {
  system: "STUDENT",
  suspended: false,
  organizer: true,
  judge: false,
  mentor: false,
  advisor: false,
  researchUnit: false,
};

test("chờ tải lại quyền: bộ chuyển không còn mục theo grant cũ, thả ra thì theo quyền mới", async ({
  page,
}, info) => {
  const refresh = await mockRefreshedViewer(page, organizer);
  await page.goto("/");
  await clickAndSettle(page, primary(page).getByRole("link", { name: "Cuộc thi" }));
  const toggle = page.locator("summary");
  await expect(toggle).toBeVisible();

  const release = refresh.hold(null);
  await page.getByRole("link", { name: "Tuổi trẻ Đại học Đà Nẵng — Trang chủ" }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByTestId("workspace-pending")).toBeVisible();
  await expect(page).toHaveTitle(/.+/);
  await expect(toggle).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ban tổ chức" })).toHaveCount(0);
  // Mục không phụ thuộc grant vẫn dùng được trong lúc chờ.
  await expect(primary(page).getByRole("link", { name: "Cuộc thi" })).toBeVisible();
  await fits(page);
  await expectNoWcagViolations(page, info);

  release();
  await expect(page.getByTestId("workspace-pending")).toHaveCount(0);
  await expect(toggle).toHaveCount(0);
  await expect(
    page.getByRole("banner").getByRole("link", {
      name: page.viewportSize()!.width < 768 ? "Trang chủ" : "Đăng nhập",
      exact: true,
    }),
  ).toBeVisible();
});

test("chờ tải lại quyền trong không gian Ban tổ chức: menu khóa, còn quyền thì mở lại", async ({
  page,
}, info) => {
  const refresh = await mockRefreshedViewer(page, organizer);
  await page.goto("/");
  await clickAndSettle(page, primary(page).getByRole("link", { name: "Cuộc thi" }));
  await page.locator("summary").click();
  await clickAndSettle(page, page.getByRole("link", { name: "Ban tổ chức" }));
  const unitLink = primary(page).getByRole("link", { name: /Đăng ký đơn vị|Đơn vị/ });
  await expect(unitLink).toBeVisible();

  const release = refresh.hold(organizer);
  await unitLink.click();
  await expect(page).toHaveURL(/\/organizer\/units\/new$/);
  await expect(page.getByTestId("workspace-pending")).toBeVisible();
  await expect(page).toHaveTitle(/.+/);
  await expect(primary(page).getByRole("link")).toHaveCount(0);
  await expect(primary(page).getByText("Ban tổ chức").filter({ visible: true })).toHaveCount(0);
  await expect(
    page
      .getByRole("navigation", { name: "Không gian làm việc" })
      .getByText("Ban tổ chức")
      .filter({ visible: true }),
  ).toHaveCount(0);
  await fits(page);
  await expectNoWcagViolations(page, info);

  release();
  await expect(unitLink).toBeVisible();
  await expect(page.locator("summary")).toBeVisible();
  await expect(page).toHaveTitle(/.+/);
});

test("320 px: menu không gian đẩy nội dung xuống, không che vùng nội dung chính", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/design-system/shell?path=/drop");
  await page.locator("summary").click();
  const menu = page.getByRole("navigation", { name: "Không gian làm việc" });
  await expect(menu).toBeVisible();
  const menuBox = (await menu.boundingBox())!;
  const mainBox = (await page.getByRole("main").boundingBox())!;
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(mainBox.y);
  await fits(page);
});

test("header sticky trên các trang thường và mobile /login hiện nút Trang chủ", async ({
  page,
}) => {
  await page.goto("/competitions");
  await expect(page.getByRole("banner")).toHaveCSS("position", "sticky");
  await expect(page.getByRole("contentinfo")).toHaveCount(1);
  await page.goto("/design-system/shell");
  await expect(page.getByRole("banner")).toHaveCSS("position", "sticky");
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
  if (page.viewportSize()!.width < 768) {
    await page.goto("/login");
    await expect(page.getByRole("banner").getByRole("link", { name: "Trang chủ" })).toHaveAttribute(
      "href",
      "/",
    );
  }
});

test("khách thấy nút Đăng nhập cùng hàng với logo trên điện thoại", async ({ page }) => {
  await page.goto("/");
  // Chân trang cũng có liên kết Đăng nhập; ở đây kiểm nút trên thanh đầu trang.
  const login = page.getByRole("banner").getByRole("link", { name: "Đăng nhập" });
  const logo = page.getByRole("link", { name: "Tuổi trẻ Đại học Đà Nẵng", exact: true });
  for (const width of [320, 360, 375, 767]) {
    await page.setViewportSize({ width, height: 740 });
    await expect(login).toHaveCount(1);
    await expect(login).toHaveAttribute("href", "/login");
    // Đo cả hai trong cùng một khung hình: thanh trên có thể còn đang đổi chiều cao sau khi đổi cỡ.
    const [button, brand] = await login.evaluate(
      (el, other) =>
        [el, other].map((node) => node.getBoundingClientRect().toJSON() as DOMRect) as [
          DOMRect,
          DOMRect,
        ],
      await logo.elementHandle(),
    );
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(button.x).toBeGreaterThanOrEqual(brand.x + brand.width);
    expect(button.y).toBe(brand.y);
    await expect(primary(page).getByRole("link")).toHaveText(["Trang chủ", "Cuộc thi", "Bảng tin"]);
    await fits(page);
  }
});

test("chân trang dẫn tới chính sách dữ liệu cá nhân cho khách", async ({ page }) => {
  await page.goto("/");
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("link", { name: "Chính sách dữ liệu cá nhân" })).toHaveAttribute(
    "href",
    "/privacy",
  );
  await expect(footer.getByRole("link", { name: "Đăng nhập" })).toHaveAttribute("href", "/login");
  await expect(footer.getByRole("link", { name: "Bảng tin" })).toHaveAttribute("href", "/feed");
  await expect(footer.getByRole("link", { name: "Dành cho doanh nghiệp" })).toHaveAttribute(
    "href",
    "/partners",
  );
  await expect(footer.getByText("Tuổi trẻ Đại học Đà Nẵng", { exact: true })).toBeVisible();
  await expect(footer.locator("img")).toHaveCount(3);
  await expect(footer.getByText("41 Lê Duẩn, Phường Hải Châu, Thành phố Đà Nẵng")).toBeVisible();
  await expect(footer.getByRole("link", { name: "(84-236) 3822041" })).toHaveAttribute(
    "href",
    "tel:+842363822041",
  );
  await expect(footer.getByRole("link", { name: "vanphong.dhdn@ac.udn.vn" })).toHaveAttribute(
    "href",
    "mailto:vanphong.dhdn@ac.udn.vn",
  );
  // Thanh đầu trang có logo Đại học Đà Nẵng, Đoàn Thanh niên và Hội Sinh viên, đều tải được.
  const brandLink = page.getByRole("link", { name: "Tuổi trẻ Đại học Đà Nẵng", exact: true });
  const logos = brandLink.locator("img");
  await expect(logos).toHaveCount(3);
  // Đại học Đà Nẵng là cấp cao nhất nên đứng đầu bên trái.
  await expect(logos.first()).toHaveAttribute("src", /dai-hoc-da-nang/);
  for (const logo of await logos.all()) {
    await expect
      .poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
      .toBe(true);
  }
  // Logo 9 nan của UD_NEXUS ở chân trang có hoạt ảnh khi không bật giảm chuyển động.
  await expect
    .poll(() => footer.evaluate((el) => el.getAnimations({ subtree: true }).length))
    .toBeGreaterThan(0);
});

test("menu tài khoản mở bằng bàn phím, có Hồ sơ và Đăng xuất, đóng bằng Escape", async ({
  page,
}, info) => {
  await page.goto("/design-system/shell");
  const toggle = page.getByRole("banner").getByRole("button", { name: /Tài khoản/ });
  if (page.viewportSize()!.width >= 768) {
    await expect(toggle).toContainText("Nguyễn Minh An");
    await expect(toggle).toContainText("Sinh viên");
  }
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const panel = page.locator(`#${await toggle.getAttribute("aria-controls")}`);
  await expect(panel.getByText("Nguyễn Minh An")).toBeVisible();
  await expect(panel.getByText("Sinh viên")).toBeVisible();
  await expect(panel.getByRole("link", { name: "Hồ sơ của tôi" })).toBeVisible();
  await expect(panel.getByRole("link", { name: "Quyền dữ liệu cá nhân" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Đăng xuất" })).toBeVisible();
  await fits(page);
  await expectNoWcagViolations(page, info);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Đăng xuất" })).toHaveCount(0);
  await expect(toggle).toBeFocused();
});

test("chú thích biểu tượng thanh trên đóng được bằng Escape mà không dời focus", async ({
  page,
  hasTouch,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/design-system/shell");
  const link = page.getByRole("banner").getByRole("link", { name: "Bảng tin" });
  const tip = link.locator("[data-nav-tip]");
  const next = page.getByRole("banner").getByRole("link", { name: "Cuộc thi" });
  const nextTip = next.locator("[data-nav-tip]");
  if (!hasTouch) {
    await link.hover();
    await expect(tip).toHaveCSS("opacity", "1");
    await expect(nextTip).toHaveCSS("opacity", "0");
  }
  await link.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  await expect(tip).toHaveCSS("opacity", "1");
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await expect(link).toBeFocused();
  // Sang mục khác thì chú thích hiện lại.
  await page.keyboard.press("Tab");
  await expect(next).toBeFocused();
  await expect(nextTip).toHaveCSS("opacity", "1");
});

test("đã đăng nhập trên điện thoại: thanh trên một hàng, chỉ còn logo Đại học Đà Nẵng", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/design-system/shell");
  const banner = page.getByRole("banner");
  const brand = banner.getByRole("link", {
    name: "Tuổi trẻ Đại học Đà Nẵng — Trang chủ",
    exact: true,
  });
  await expect(brand.locator("img:visible")).toHaveCount(1);
  await expect(brand.locator("img:visible")).toHaveAttribute("src", /dai-hoc-da-nang/);
  expect((await banner.boundingBox())!.height).toBeLessThanOrEqual(66);
});
