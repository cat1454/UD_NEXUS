import { describe, expect, it } from "vitest";

import { RATE_LIMIT_RULES, rateLimitKey } from "./rate-limit";

describe("RATE_LIMIT_RULES", () => {
  it("đăng nhập giới hạn 10 lần mỗi phút theo Tab 2", () => {
    expect(RATE_LIMIT_RULES.login).toEqual({ name: "login", limit: 10, windowSeconds: 60 });
  });

  it("báo cáo giới hạn 20 lần mỗi giờ theo tài khoản theo Tab 2", () => {
    expect(RATE_LIMIT_RULES.report).toEqual({ name: "report", limit: 20, windowSeconds: 3600 });
  });
});

describe("rateLimitKey", () => {
  it("gắn tên quy tắc và đối tượng đếm vào khóa", () => {
    expect(rateLimitKey(RATE_LIMIT_RULES.login, "ip:203.0.113.7")).toBe(
      "rate_limit:login:ip:203.0.113.7",
    );
  });
});
