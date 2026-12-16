import { apiRoute } from "@/lib/api/route";
import { defaultTeamJoinDeps } from "@/lib/teams/deps";
import { joinTeamByLinkEndpoint } from "@/lib/teams/endpoints";
import { createJoinTeamByLinkHandler } from "@/lib/teams/handlers";

// API-25 (T-022): Gia nhập đội bằng token đường dẫn mời 128 bit (/teams/join?token=...).
export const POST = apiRoute(
  joinTeamByLinkEndpoint,
  createJoinTeamByLinkHandler(defaultTeamJoinDeps),
);
