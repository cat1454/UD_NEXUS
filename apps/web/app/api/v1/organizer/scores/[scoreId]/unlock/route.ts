import { apiRoute } from "@/lib/api/route";
import { unlockJudgeScoreEndpoint } from "@/lib/judging/assignment-write-endpoints";
import {
  createUnlockJudgeScoreHandler,
  judgeAssignmentWriteDeps,
} from "@/lib/judging/assignment-write-handlers";

export const POST = apiRoute(
  unlockJudgeScoreEndpoint,
  createUnlockJudgeScoreHandler(judgeAssignmentWriteDeps),
);
