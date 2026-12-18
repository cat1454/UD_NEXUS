import { apiRoute } from "@/lib/api/route";
import { listOrganizerMembersEndpoint } from "@/lib/organizer/members/endpoints";
import { listOrganizerMembers } from "@/lib/organizer/members/list";
export const GET = apiRoute(listOrganizerMembersEndpoint, listOrganizerMembers);
