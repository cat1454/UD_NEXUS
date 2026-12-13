import { apiRoute } from "@/lib/api/route";
import { defaultTeamJoinDeps } from "@/lib/teams/deps";
import { joinTeamByCodeEndpoint } from "@/lib/teams/endpoints";
import { createJoinTeamByCodeHandler } from "@/lib/teams/handlers";

// API-24 (T-022): Gia nhập đội bằng mã mời Crockford Base32 kèm giới hạn 10 sai/giờ/tài khoản, 30 sai/giờ/IP.
export const POST = apiRoute(
  joinTeamByCodeEndpoint,
  createJoinTeamByCodeHandler(defaultTeamJoinDeps),
);
