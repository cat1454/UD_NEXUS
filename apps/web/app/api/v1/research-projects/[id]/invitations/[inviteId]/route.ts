import { defaultResearchDeps } from "@/lib/research/deps";
import { respondResearchInvitationRoute } from "@/lib/research/invitations";

export const PATCH = respondResearchInvitationRoute(defaultResearchDeps);
