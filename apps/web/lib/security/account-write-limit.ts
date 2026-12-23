// Mức trần chung cho request ghi đã đăng nhập (T-502, ADR-50): chặn một tài khoản gọi dồn vào các API chưa
// có ngưỡng riêng. Đếm theo tài khoản, không theo IP, vì cả trường có thể dùng chung một IP.
import { CORRELATION_ID_HEADER, RATE_LIMIT_RULES } from "@ud-nexus/core";

import { defaultRateLimitDeps } from "./deps";
import { enforceUserRateLimit, type RateLimiter } from "./rate-limit";

// Tạo bộ đếm trong `hit` để thiếu cấu hình Redis cũng đi vào nhánh "cho qua và ghi log" của ADR-28.
const defaultLimiter: RateLimiter = {
  hit: async (rule, subject) => defaultRateLimitDeps.limiter().hit(rule, subject),
};

// Route có `beforeBody` xác thực hai lần trên cùng một Request; chỉ đếm lần đầu.
const countedRequests = new WeakSet<Request>();

/** Đếm một request ghi của tài khoản; quá 300 lần/phút thì ném 429 RATE_LIMITED. */
export async function enforceAccountWriteLimit(
  request: Request,
  userId: string,
  limiter: RateLimiter = defaultLimiter,
): Promise<void> {
  if (countedRequests.has(request)) return;
  countedRequests.add(request);
  await enforceUserRateLimit(
    limiter,
    RATE_LIMIT_RULES.accountWrite,
    userId,
    request.headers.get(CORRELATION_ID_HEADER) ?? undefined,
  );
}
