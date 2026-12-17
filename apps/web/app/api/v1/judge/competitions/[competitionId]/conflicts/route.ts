import { apiRoute } from "@/lib/api/route";
import {
  createGetJudgeConflictsHandler,
  getJudgeConflictsDeps,
} from "@/lib/judging/conflicts-handlers";
import { getJudgeConflictsEndpoint } from "@/lib/judging/conflicts-endpoints";

export const GET = apiRoute(
  getJudgeConflictsEndpoint,
  createGetJudgeConflictsHandler(getJudgeConflictsDeps),
);
