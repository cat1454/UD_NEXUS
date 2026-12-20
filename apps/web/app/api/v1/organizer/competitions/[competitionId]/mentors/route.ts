import { apiRoute } from "@/lib/api/route";
import { listCompetitionMentorsEndpoint } from "@/lib/mentoring/endpoints";
import {
  createListCompetitionMentorsHandler,
  mentoringHandlersDeps,
} from "@/lib/mentoring/handlers";

export const GET = apiRoute(
  listCompetitionMentorsEndpoint,
  createListCompetitionMentorsHandler(mentoringHandlersDeps),
);
