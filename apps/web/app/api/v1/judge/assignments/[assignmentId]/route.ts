import { apiRoute } from "@/lib/api/route";
import { getJudgeAssignmentEndpoint } from "@/lib/judging/score-endpoints";
import { createGetJudgeAssignmentHandler, judgeScoreDeps } from "@/lib/judging/score-handlers";

export const GET = apiRoute(
  getJudgeAssignmentEndpoint,
  createGetJudgeAssignmentHandler(judgeScoreDeps),
);
