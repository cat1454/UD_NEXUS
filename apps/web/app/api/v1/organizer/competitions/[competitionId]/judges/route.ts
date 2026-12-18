import { apiRoute } from "@/lib/api/route";
import {
  createListCompetitionJudgesHandler,
  listCompetitionJudgesDeps,
} from "@/lib/judging/judges-handlers";
import { listCompetitionJudgesEndpoint } from "@/lib/judging/judges-endpoints";

export const GET = apiRoute(
  listCompetitionJudgesEndpoint,
  createListCompetitionJudgesHandler(listCompetitionJudgesDeps),
);
