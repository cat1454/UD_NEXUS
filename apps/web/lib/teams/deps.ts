import { readOrigin, readTeamInviteTtlDays } from "@ud-nexus/core";

import { getPrisma } from "@/lib/db";

import type { TeamsDeps } from "./handlers";
import { generateTeamInviteCredentials } from "./invite-crypto";

const DEV_WEB_ORIGIN = "http://localhost:3000";

export const defaultTeamsDeps: TeamsDeps = {
  prisma: getPrisma,
  generateInvite: generateTeamInviteCredentials,
  webOrigin: () => readOrigin(process.env, "WEB_ORIGIN", DEV_WEB_ORIGIN),
  inviteTtlDays: () => readTeamInviteTtlDays(process.env),
  now: () => new Date(),
};
