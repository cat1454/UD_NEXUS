import { describe, expect, it } from "vitest";

import {
  TEAM_INVITE_MAX_FAILED_PER_IP_PER_HOUR,
  TEAM_INVITE_MAX_FAILED_PER_USER_PER_HOUR,
  TEAM_INVITE_RATE_LIMIT_WINDOW_SECONDS,
  teamInviteIpRateLimitKey,
  teamInviteUserRateLimitKey,
} from "./invite-rate-limit";

describe("invite-rate-limit: ngưỡng và khóa Redis cho API-24 (T-022)", () => {
  it("đặt đúng ngưỡng Tab 2: 10 lần sai/giờ/tài khoản và 30 lần sai/giờ/IP", () => {
    expect(TEAM_INVITE_RATE_LIMIT_WINDOW_SECONDS).toBe(3600);
    expect(TEAM_INVITE_MAX_FAILED_PER_USER_PER_HOUR).toBe(10);
    expect(TEAM_INVITE_MAX_FAILED_PER_IP_PER_HOUR).toBe(30);
    expect(teamInviteUserRateLimitKey("u-1")).toBe("rate_limit:team_invite:user:u-1");
    expect(teamInviteIpRateLimitKey("203.0.113.7")).toBe("rate_limit:team_invite:ip:203.0.113.7");
  });
});
