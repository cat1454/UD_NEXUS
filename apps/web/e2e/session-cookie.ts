import { test, type Page } from "@playwright/test";

const SESSION_COOKIE = "ud_session";

/**
 * Đặt cookie phiên giả cho test giả lập API-04 ở trình duyệt. Người đã đăng nhập luôn có cookie này; thiếu nó
 * thì máy chủ kết luận ngay là khách và trang không hỏi API-04 nữa (T-504). Giá trị không khớp phiên nào.
 */
export async function setPlaceholderSessionCookie(page: Page): Promise<void> {
  const { baseURL } = test.info().project.use;
  if (!baseURL) throw new Error("Thiếu baseURL cho E2E");
  await page
    .context()
    .addCookies([{ name: SESSION_COOKIE, value: "e2e-khong-phai-phien-that", url: baseURL }]);
}
