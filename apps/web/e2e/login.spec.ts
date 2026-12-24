// Đăng nhập và chấp thuận dữ liệu cá nhân (SC-05, T-040). API-04 và API-03 được giả lập ở tầng mạng
// của trình duyệt để E2E không cần CSDL; luồng thật với đăng nhập giả lập kiểm bằng tay trên dev server.
import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";
import { setPlaceholderSessionCookie } from "./session-cookie";

const SESSION_URL = "**/api/v1/auth/session";
const CONSENTS_URL = "**/api/v1/auth/consents";
const START_URL = "**/api/v1/auth/oidc/google/start**";
const CSRF = "csrf-e2e-token";

function sessionBody(over: Record<string, unknown> = {}) {
  return {
    user: { id: "11111111-1111-4111-8111-111111111111", email: "sv@vku.udn.vn", fullName: "SV" },
    roles: { system: "STUDENT", organizerUnits: [] },
    verificationStatus: "DOMAIN_VERIFIED",
    accountStatus: "ACTIVE",
    sessionScope: "FULL",
    csrfToken: CSRF,
    consentRequired: false,
    ...over,
  };
}

async function mockGuest(page: Page) {
  await page.route(SESSION_URL, (route) =>
    route.fulfill({
      status: 401,
      json: {
        errorCode: "UNAUTHENTICATED",
        message: "Bạn chưa đăng nhập.",
        hint: "Đăng nhập lại.",
      },
    }),
  );
}

async function mockSession(page: Page, over: Record<string, unknown> = {}) {
  await setPlaceholderSessionCookie(page);
  await page.route(SESSION_URL, (route) => route.fulfill({ status: 200, json: sessionBody(over) }));
}

// Next chèn thêm một role="alert" cho thông báo chuyển trang, nên chỉ tìm trong vùng nội dung chính.
const alertOf = (page: Page) => page.getByRole("main").getByRole("alert");

async function expectAppealContact(page: Page) {
  const alert = alertOf(page);
  await expect(alert).toContainText("Bạn có thể xem quyết định đình chỉ và gửi khiếu nại tại");
  const contact = alert.getByRole("link", { name: "Xử lý vi phạm và khiếu nại" });
  await expect(contact).toBeVisible();
  await expect(contact).toHaveAttribute("href", "/me/appeals");
}

async function expectFits(page: Page) {
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fits, "trang không được cuộn ngang").toBe(true);
}

async function scrollToEnd(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight - window.scrollY,
      ),
    )
    .toBeLessThanOrEqual(1);
}

test.describe("khách", () => {
  test.beforeEach(async ({ page }) => mockGuest(page));

  test("hiện thẻ đăng nhập Google, không có ô mật khẩu, đạt axe và không cuộn ngang", async ({
    page,
  }, info) => {
    await page.goto("/login");
    await expect(page).toHaveTitle("Đăng nhập · UD_NEXUS");
    await expect(
      page.getByRole("heading", { level: 1, name: "Đăng nhập vào UD_NEXUS" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Đăng nhập với Google" })).toBeVisible();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page.getByText("Email trường dùng Microsoft 365")).toBeVisible();
    await expect(alertOf(page)).toHaveCount(0);
    await expectFits(page);
    await expectNoWcagViolations(page, info);
  });

  test("đi tới nút Đăng nhập bằng bàn phím và chuyển hướng kèm returnTo nội bộ", async ({
    page,
  }) => {
    let requested: URL | undefined;
    await page.route(START_URL, async (route) => {
      requested = new URL(route.request().url());
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.fulfill({ status: 200, contentType: "text/html", body: "<title>Google</title>" });
    });
    // Trình duyệt còn đang chờ Google nên trang cũ vẫn sống: ghi lại nút khi nó chuyển sang trạng thái bận.
    await page.addInitScript(() => {
      new MutationObserver(() => {
        const busy = document.querySelector("main button[aria-busy=true]");
        if (busy) sessionStorage.setItem("nut-dang-nhap", busy.textContent ?? "");
      }).observe(document, { subtree: true, childList: true, attributes: true });
    });
    await page.goto("/login?returnTo=%2Fcompetitions%3Ftab%3Dmoi");
    const button = page.getByRole("button", { name: "Đăng nhập với Google" });
    await expect(button).toBeVisible();
    await page.keyboard.press("Tab"); // liên kết "Bỏ qua điều hướng"
    for (
      let i = 0;
      i < 20 && !(await button.evaluate((el) => el === document.activeElement));
      i++
    ) {
      await page.keyboard.press("Tab");
    }
    await expect(button).toBeFocused();
    await button.press("Enter", { noWaitAfter: true });
    await expect(page).toHaveTitle("Google");
    const snapshot = await page.evaluate(() => sessionStorage.getItem("nut-dang-nhap"));
    expect(snapshot).toBe("Đang chuyển hướng sang Google…");
    expect(requested?.pathname).toBe("/api/v1/auth/oidc/google/start");
    expect(requested?.searchParams.get("returnTo")).toBe("/competitions?tab=moi");
  });

  test("returnTo ra ngoài hệ thống không được chuyển đi", async ({ page }) => {
    let requested: URL | undefined;
    await page.route(START_URL, async (route) => {
      requested = new URL(route.request().url());
      await route.fulfill({ status: 200, contentType: "text/html", body: "<title>Google</title>" });
    });
    await page.goto("/login?returnTo=https%3A%2F%2Fevil.example%2Fphish");
    await page.getByRole("button", { name: "Đăng nhập với Google" }).click();
    await expect(page).toHaveTitle("Google");
    expect(requested?.searchParams.has("returnTo")).toBe(false);
  });

  test("người dùng hủy ở Google: báo nhẹ nhàng, chỉ cách thử lại", async ({ page }, info) => {
    await page.goto("/login?error=access_denied");
    const note = page.getByRole("status").filter({ hasText: "Bạn đã hủy đăng nhập" });
    await expect(note).toBeVisible();
    await expect(note).toContainText("Bấm Đăng nhập với Google để thử lại.");
    await expect(page.getByRole("button", { name: "Đăng nhập với Google" })).toBeVisible();
    await expectNoWcagViolations(page, info);
  });

  test("email chưa được Google xác minh: lỗi kèm hướng dẫn và liên kết tài khoản Google", async ({
    page,
  }, info) => {
    await page.goto("/login?error=email_not_verified");
    const alert = alertOf(page);
    await expect(alert).toContainText("Email chưa được Google xác minh.");
    const link = alert.getByRole("link", { name: /Mở tài khoản Google/ });
    await expect(link).toHaveAttribute("href", "https://myaccount.google.com");
    await expect(alert.getByRole("button", { name: "Thử lại" })).toBeVisible();
    await expectFits(page);
    await expectNoWcagViolations(page, info);
  });

  test("email đã gắn với tài khoản khác có hướng dẫn khôi phục", async ({ page }) => {
    await page.goto("/login?error=conflict");
    await expect(alertOf(page)).toContainText("Email này đã gắn với một tài khoản khác.");
    await expect(alertOf(page)).toContainText("Liên hệ Quản trị viên Đại học Đà Nẵng");
  });

  test("thử lại sau lỗi vẫn giữ trang đích", async ({ page }) => {
    let requested: URL | undefined;
    await page.route(START_URL, async (route) => {
      requested = new URL(route.request().url());
      await route.fulfill({ status: 200, contentType: "text/html", body: "<title>Google</title>" });
    });
    await page.goto("/login?error=conflict&returnTo=%2Fcompetitions%2Fabc");
    await alertOf(page).getByRole("button", { name: "Thử lại" }).click();
    await expect(page).toHaveTitle("Google");
    expect(requested?.searchParams.get("returnTo")).toBe("/competitions/abc");
  });

  test("mã lỗi lạ vẫn có thông điệp chung, không in mã kỹ thuật", async ({ page }) => {
    await page.goto("/login?error=server_error");
    await expect(alertOf(page)).toContainText("Không đăng nhập được");
    await expect(page.getByRole("main")).not.toContainText("server_error");
  });
});

test.describe("trạng thái phiên", () => {
  test("đang tải: hiện khung chờ có thông báo cho trình đọc màn hình", async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await setPlaceholderSessionCookie(page);
    await page.route(SESSION_URL, async (route) => {
      await gate;
      await route.fulfill({ status: 401, json: { message: "m", hint: "h" } });
    });
    await page.goto("/login");
    await expect(
      page.getByRole("status").filter({ hasText: "Đang kiểm tra phiên đăng nhập" }),
    ).toBeAttached();
    await expect(page.getByRole("button", { name: "Đăng nhập với Google" })).toHaveCount(0);
    release();
    await expect(page.getByRole("button", { name: "Đăng nhập với Google" })).toBeVisible();
  });

  test("không đọc được phiên: báo lỗi và Thử lại gọi lại API", async ({ page }, info) => {
    await setPlaceholderSessionCookie(page);
    let calls = 0;
    await page.route(SESSION_URL, (route) => {
      calls += 1;
      if (calls === 1) {
        return route.fulfill({
          status: 503,
          json: {
            message: "Dịch vụ chưa sẵn sàng.",
            hint: "Thử lại sau ít phút.",
            correlationId: "cid-503",
          },
        });
      }
      return route.fulfill({ status: 401, json: { message: "m", hint: "h" } });
    });
    await page.goto("/login");
    const alert = alertOf(page);
    await expect(alert).toContainText("Dịch vụ chưa sẵn sàng.");
    await expect(alert).toContainText("cid-503");
    await expectNoWcagViolations(page, info);
    await alert.getByRole("button", { name: "Thử lại" }).click();
    await expect(page.getByRole("button", { name: "Đăng nhập với Google" })).toBeVisible();
    expect(calls).toBe(2);
  });

  test("tài khoản bị đình chỉ: thấy thông báo đình chỉ, không qua chấp thuận", async ({
    page,
  }, info) => {
    await mockSession(page, {
      accountStatus: "SUSPENDED",
      sessionScope: "SUSPENDED_APPEAL_ONLY",
      consentRequired: true,
    });
    await page.goto("/login?step=consent");
    await expect(alertOf(page)).toContainText("Tài khoản đang bị đình chỉ");
    await expectAppealContact(page);
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expectFits(page);
    await expectNoWcagViolations(page, info);
    await expect(page.locator('a[href="/me/appeals"]')).toBeVisible();
  });

  test("đã đăng nhập: về returnTo nội bộ", async ({ page }) => {
    await mockSession(page);
    await page.goto("/login?returnTo=%2Ffeed");
    await expect(page).toHaveURL(/\/feed$/);
  });

  test("đã đăng nhập mà returnTo là trang ngoài hoặc chính /login: sinh viên về /feed, không lặp", async ({
    page,
  }) => {
    await mockSession(page);
    await page.goto("/login?returnTo=https%3A%2F%2Fevil.example%2F");
    await expect(page).toHaveURL(/\/feed$/);
    await page.goto("/login?returnTo=%2Flogin");
    await expect(page).toHaveURL(/\/feed$/);
  });
});

test.describe("chấp thuận dữ liệu", () => {
  test.beforeEach(async ({ page }) => mockSession(page, { consentRequired: true }));

  test("ba mục đích, mục bắt buộc khóa, mục tùy chọn chưa chọn; đạt axe, không cuộn ngang", async ({
    page,
  }, info) => {
    await page.goto("/login?step=consent");
    await expect(
      page.getByRole("heading", { level: 1, name: "Chấp thuận sử dụng dữ liệu" }),
    ).toBeVisible();
    const required = page.getByRole("checkbox", { name: "Hồ sơ và thông tin đội thi" });
    await expect(required).toBeChecked();
    await expect(required).toBeDisabled();
    await expect(page.getByRole("checkbox", { name: "Mã số sinh viên" })).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Lưu tin nhắn/ })).not.toBeChecked();
    await expect(page.getByRole("listitem").filter({ hasText: /^2\. Chấp thuận/ })).toHaveAttribute(
      "aria-current",
      "step",
    );
    await expect(page.getByRole("link", { name: /Xem chính sách đầy đủ/ })).toBeVisible();
    await expectFits(page);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expectNoWcagViolations(page, info);
    await scrollToEnd(page);
    await expectNoWcagViolations(page, info);
  });

  test("mở được chính sách đầy đủ ở tab mới, lựa chọn đang dở vẫn còn", async ({
    page,
    context,
  }, info) => {
    await page.goto("/login?step=consent");
    const student = page.getByRole("checkbox", { name: "Mã số sinh viên" });
    await student.check();
    const opened = context.waitForEvent("page");
    await page.getByRole("link", { name: /Xem chính sách đầy đủ/ }).click();
    const policy = await opened;
    await expect(
      policy.getByRole("heading", { level: 1, name: "Chính sách dữ liệu cá nhân" }),
    ).toBeVisible();
    await expect(policy.getByRole("main")).toContainText("Phiên bản 2026.12");
    await expect(policy.getByRole("main")).toContainText("Mã số sinh viên");
    expect((await page.request.get(policy.url())).status()).toBe(200);
    await expectFits(policy);
    await expectNoWcagViolations(policy, info);
    await expect(student).toBeChecked();
  });

  test("chọn bằng bàn phím, gửi kèm mã CSRF rồi về returnTo", async ({ page }) => {
    let headers: Record<string, string> = {};
    let body: unknown;
    await page.route(CONSENTS_URL, (route) => {
      headers = route.request().headers();
      body = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: { consents: [] } });
    });
    await page.goto("/login?step=consent&returnTo=%2Ffeed");
    const student = page.getByRole("checkbox", { name: "Mã số sinh viên" });
    await student.focus();
    await page.keyboard.press("Space");
    await expect(student).toBeChecked();
    const submit = page.getByRole("button", { name: "Đồng ý và tiếp tục" });
    await submit.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/feed$/);
    expect(headers["x-csrf-token"]).toBe(CSRF);
    expect(body).toEqual({
      purposes: ["CORE_PROCESSING", "STUDENT_CODE"],
      termsVersion: "2026.12",
    });
  });

  test("chỉ đồng ý mục bắt buộc vẫn gửi được", async ({ page }) => {
    let body: unknown;
    await page.route(CONSENTS_URL, (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: { consents: [] } });
    });
    await page.goto("/login?step=consent");
    await page.getByRole("button", { name: "Đồng ý và tiếp tục" }).click();
    await expect(page).toHaveURL(/\/feed$/);
    expect(body).toMatchObject({ purposes: ["CORE_PROCESSING"] });
  });

  test("đang gửi: nút busy, không gửi lặp", async ({ page }) => {
    // Giữ phản hồi tới khi test thả: cửa sổ "đang gửi" không phụ thuộc tốc độ máy.
    let calls = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route(CONSENTS_URL, async (route) => {
      calls += 1;
      await gate;
      await route.fulfill({ status: 201, json: { consents: [] } });
    });
    await page.goto("/login?step=consent");
    const submit = page.getByRole("button", { name: "Đồng ý và tiếp tục" });
    await submit.dblclick();
    await expect(submit).toHaveAttribute("aria-busy", "true");
    await submit.click({ force: true });
    await page.keyboard.press("Enter");
    release();
    await expect(page).toHaveURL(/\/feed$/);
    expect(calls).toBe(1);
  });

  test("lỗi CSRF: giữ nguyên lựa chọn, hiện hướng dẫn tải lại", async ({ page }, info) => {
    await page.route(CONSENTS_URL, (route) =>
      route.fulfill({
        status: 403,
        json: {
          errorCode: "CSRF_INVALID",
          message: "Thiếu hoặc sai mã chống giả mạo yêu cầu.",
          hint: "Tải lại trang rồi thử lại.",
          correlationId: "cid-csrf",
        },
      }),
    );
    await page.goto("/login?step=consent");
    const chat = page.getByRole("checkbox", { name: /Lưu tin nhắn/ });
    await chat.check();
    await page.getByRole("button", { name: "Đồng ý và tiếp tục" }).click();
    const alert = alertOf(page);
    await expect(alert).toContainText("Tải lại trang rồi thử lại.");
    await expect(alert).not.toContainText("cid-csrf");
    await expect(chat).toBeChecked();
    await scrollToEnd(page);
    await expectNoWcagViolations(page, info);
  });

  test("phiên hết hạn khi gửi: quay về bước đăng nhập kèm thông báo", async ({ page }) => {
    await page.route(CONSENTS_URL, (route) =>
      route.fulfill({
        status: 401,
        json: {
          errorCode: "UNAUTHENTICATED",
          message: "Bạn chưa đăng nhập hoặc phiên đã hết hạn.",
          hint: "Đăng nhập lại.",
        },
      }),
    );
    await page.goto("/login?step=consent");
    await page.getByRole("button", { name: "Đồng ý và tiếp tục" }).click();
    await expect(alertOf(page)).toContainText("phiên đã hết hạn");
    await expect(page.getByRole("button", { name: "Đăng nhập với Google" })).toBeVisible();
  });

  test("tài khoản bị đình chỉ khi đang gửi: chuyển sang thông báo đình chỉ", async ({ page }) => {
    await page.route(CONSENTS_URL, (route) =>
      route.fulfill({
        status: 403,
        json: {
          errorCode: "ACCOUNT_SUSPENDED",
          message: "Tài khoản đang bị khóa.",
          hint: "Gửi khiếu nại.",
        },
      }),
    );
    await page.goto("/login?step=consent");
    await page.getByRole("button", { name: "Đồng ý và tiếp tục" }).click();
    await expect(alertOf(page)).toContainText("Tài khoản đang bị đình chỉ");
    await expectAppealContact(page);
  });

  test("mất mạng khi gửi: báo lỗi kết nối", async ({ page }) => {
    await page.route(CONSENTS_URL, (route) => route.abort("failed"));
    await page.goto("/login?step=consent");
    await page.getByRole("button", { name: "Đồng ý và tiếp tục" }).click();
    await expect(alertOf(page)).toContainText("Không kết nối được tới máy chủ.");
  });
});
