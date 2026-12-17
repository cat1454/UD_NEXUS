import { apiRoute } from "@/lib/api/route";
import {
  createGetJudgeConflictsHandler,
  createPutJudgeConflictsHandler,
  getJudgeConflictsDeps,
} from "@/lib/judging/conflicts-handlers";
import {
  getJudgeConflictsEndpoint,
  putJudgeConflictsEndpoint,
} from "@/lib/judging/conflicts-endpoints";

export const GET = apiRoute(
  getJudgeConflictsEndpoint,
  createGetJudgeConflictsHandler(getJudgeConflictsDeps),
);

export const PUT = apiRoute(
  putJudgeConflictsEndpoint,
  createPutJudgeConflictsHandler(getJudgeConflictsDeps),
);
