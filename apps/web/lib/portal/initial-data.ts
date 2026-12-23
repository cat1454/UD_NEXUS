// Dữ liệu cho lần hiển thị đầu của trang công khai (T-504). Gọi thẳng Route Handler trong cùng tiến trình
// nên quyền xem, lọc bản nháp và trích đoạn cho khách đi qua đúng một đường với API.
import { cookies } from "next/headers";

import type { RouteHandlerContext } from "@/lib/api/route";
import { SESSION_COOKIE } from "@/lib/auth/session";

type GetHandler = (request: Request, context?: RouteHandlerContext) => Promise<Response>;

/** Chỉ để dựng `Request`; handler đọc đường dẫn và tham số, không gọi mạng tới địa chỉ này. */
const IN_PROCESS_ORIGIN = "http://in-process.invalid";

/** Trình duyệt có gửi cookie phiên hay không; có cookie chưa chắc phiên còn hiệu lực. */
export async function hasSessionCookie(): Promise<boolean> {
  return ((await cookies()).get(SESSION_COOKIE)?.value ?? "") !== "";
}

/**
 * Thân JSON của một API GET, đọc bằng phiên của người đang mở trang. Trả `undefined` khi API không trả 2xx:
 * màn hình tự gọi lại API ở trình duyệt và hiện đúng thông báo lỗi như khi không có dữ liệu sẵn.
 */
export async function readInitialJson(
  handler: GetHandler,
  path: string,
  params: Record<string, string> = {},
): Promise<unknown> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const request = new Request(new URL(path, IN_PROCESS_ORIGIN), {
    headers: token ? { cookie: `${SESSION_COOKIE}=${token}` } : {},
  });
  const response = await handler(request, { params: Promise.resolve(params) });
  if (!response.ok) return undefined;
  return (await response.json()) as unknown;
}
