import { apiRoute } from "@/lib/api/route";
import { saveJudgeScoreEndpoint } from "@/lib/judging/score-endpoints";
import { createSaveJudgeScoreHandler, judgeScoreDeps } from "@/lib/judging/score-handlers";

export const PUT = apiRoute(saveJudgeScoreEndpoint, createSaveJudgeScoreHandler(judgeScoreDeps));
