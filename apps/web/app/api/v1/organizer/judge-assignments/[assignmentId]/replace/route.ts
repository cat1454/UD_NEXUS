import { apiRoute } from "@/lib/api/route";
import { replaceJudgeAssignmentEndpoint } from "@/lib/judging/assignment-write-endpoints";
import {
  createReplaceJudgeAssignmentHandler,
  judgeAssignmentWriteDeps,
} from "@/lib/judging/assignment-write-handlers";

export const POST = apiRoute(
  replaceJudgeAssignmentEndpoint,
  createReplaceJudgeAssignmentHandler(judgeAssignmentWriteDeps),
);
