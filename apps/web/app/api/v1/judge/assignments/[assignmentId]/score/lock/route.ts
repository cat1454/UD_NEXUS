import { apiRoute } from "@/lib/api/route";
import { lockJudgeScoreEndpoint } from "@/lib/judging/score-endpoints";
import { createLockJudgeScoreHandler, judgeScoreDeps } from "@/lib/judging/score-handlers";

export const POST = apiRoute(lockJudgeScoreEndpoint, createLockJudgeScoreHandler(judgeScoreDeps));
