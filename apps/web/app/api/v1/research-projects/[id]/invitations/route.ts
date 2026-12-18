import { defaultResearchDeps } from "@/lib/research/deps";
import { inviteResearchCollaboratorRoute } from "@/lib/research/invitations";

export const POST = inviteResearchCollaboratorRoute(defaultResearchDeps);
