import { apiRoute } from "@/lib/api/route";
import { createJudgeAssignmentsEndpoint } from "@/lib/judging/assignment-write-endpoints";
import {
  createJudgeAssignmentsHandler,
  judgeAssignmentWriteDeps,
} from "@/lib/judging/assignment-write-handlers";
import { listRoundJudgeAssignmentsEndpoint } from "@/lib/judging/assignments-endpoints";
import {
  createListRoundJudgeAssignmentsHandler,
  listRoundJudgeAssignmentsDeps,
} from "@/lib/judging/assignments-handlers";

export const POST = apiRoute(
  createJudgeAssignmentsEndpoint,
  createJudgeAssignmentsHandler(judgeAssignmentWriteDeps),
);
export const GET = apiRoute(
  listRoundJudgeAssignmentsEndpoint,
  createListRoundJudgeAssignmentsHandler(listRoundJudgeAssignmentsDeps),
);
