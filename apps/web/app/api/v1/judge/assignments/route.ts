import { apiRoute } from "@/lib/api/route";
import { listJudgeAssignmentsEndpoint } from "@/lib/judging/score-endpoints";
import { createListJudgeAssignmentsHandler, judgeScoreDeps } from "@/lib/judging/score-handlers";

export const GET = apiRoute(
  listJudgeAssignmentsEndpoint,
  createListJudgeAssignmentsHandler(judgeScoreDeps),
);
