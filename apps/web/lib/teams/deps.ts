import { readOrigin, readTeamInviteTtlDays } from "@ud-nexus/core";

import { getPrisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";
import { defaultRateLimitDeps } from "@/lib/security/deps";

import type { TeamJoinDeps, TeamsDeps } from "./handlers";
import { generateTeamInviteCredentials } from "./invite-crypto";
import { createRedisTeamInviteRateLimiter, type TeamInviteRateLimiter } from "./invite-rate-limit";

const DEV_WEB_ORIGIN = "http://localhost:3000";

let inviteRateLimiter: TeamInviteRateLimiter | undefined;

export const defaultTeamsDeps: TeamsDeps = {
  prisma: getPrisma,
  generateInvite: generateTeamInviteCredentials,
  webOrigin: () => readOrigin(process.env, "WEB_ORIGIN", DEV_WEB_ORIGIN),
  inviteTtlDays: () => readTeamInviteTtlDays(process.env),
  now: () => new Date(),
};

// Tạo kết nối Redis khi có request đầu tiên để `next build` không đòi REDIS_URL;
// tái sử dụng nguyên nguồn IP client dùng chung từ T-049 (`defaultRateLimitDeps.clientIpSource`).
export const defaultTeamJoinDeps: TeamJoinDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  inviteRateLimiter: () => (inviteRateLimiter ??= createRedisTeamInviteRateLimiter(getRedis())),
  clientIpSource: defaultRateLimitDeps.clientIpSource,
  // TODO(T-032/T-044): Điểm tích hợp tạm, chưa gửi thông báo thực tế; khi có bảng outbox_events
  // và notifications sẽ chuyển sang ghi sự kiện Outbox `team.member_joined` trong cùng transaction.
  notifyLeaderOnMemberJoined: (event) => {
    console.info(
      JSON.stringify({
        level: "info",
        msg: "team.member_joined",
        teamId: event.teamId,
        competitionId: event.competitionId,
        leaderUserId: event.leaderUserId,
        joinedUserId: event.joinedUserId,
        status: event.status,
        joinedVia: event.joinedVia,
      }),
    );
  },
};
