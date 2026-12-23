// Ba API gọi ra ngoài để kiểm liên kết dùng chung một bộ đếm và bị chặn trước khi chạm CSDL (T-502).
import { RATE_LIMIT_RULES } from "@ud-nexus/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as inviteMember } from "@/app/api/v1/organizer/units/[unitId]/member-invitations/route";
import { PUT as fixLink } from "@/app/api/v1/submissions/[submissionId]/links/[linkId]/route";
import { POST as preflight } from "@/app/api/v1/submissions/[submissionId]/preflight/route";
import { POST as submit } from "@/app/api/v1/submissions/[submissionId]/submit/route";
import type { RateLimiter } from "@/lib/security/rate-limit";

const { hit, requireSession } = vi.hoisted(() => ({
  hit: vi.fn<RateLimiter["hit"]>(),
  requireSession: vi.fn(),
}));
const ID = "0193f3a0-7c2e-7b4a-9d1e-2f6a8b0c4d5e";

vi.mock("@/lib/security/deps", () => ({ defaultRateLimitDeps: { limiter: () => ({ hit }) } }));
vi.mock("@/lib/db", () => ({ getPrisma: () => ({}) }));
vi.mock("@/lib/auth/guard", async (load) => ({ ...(await load<object>()), requireSession }));

const routes = [
  ["API-34", preflight, "POST", { submissionId: ID }, RATE_LIMIT_RULES.submissionCheck],
  ["API-35", submit, "POST", { submissionId: ID }, RATE_LIMIT_RULES.submissionCheck],
  ["API-36", fixLink, "PUT", { submissionId: ID, linkId: ID }, RATE_LIMIT_RULES.submissionCheck],
  ["lời mời đơn vị", inviteMember, "POST", { unitId: ID }, RATE_LIMIT_RULES.unitInvitation],
] as const;

describe("giới hạn tần suất của API gọi ra ngoài và gửi email", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    requireSession.mockReset().mockResolvedValue({ userId: ID });
    hit.mockReset().mockResolvedValue({ allowed: false, retryAfterSeconds: 9 });
  });

  it.each(routes)(
    "%s hết lượt trả 429 kèm Retry-After",
    async (_id, route, method, params, rule) => {
      const response = await route(new Request("http://localhost/", { method }), {
        params: Promise.resolve(params),
      });

      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBe("9");
      expect(await response.json()).toMatchObject({
        errorCode: "RATE_LIMITED",
        hint: "Thử lại sau 9 giây.",
      });
      expect(hit).toHaveBeenCalledExactlyOnceWith(rule, `user:${ID}`);
      expect(requireSession).toHaveBeenCalledOnce();
    },
  );
});
