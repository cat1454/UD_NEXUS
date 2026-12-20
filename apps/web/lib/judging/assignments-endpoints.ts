import { pageQuerySchema, paginatedSchema } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const assignmentStatus = z.enum(["ASSIGNED", "IN_PROGRESS", "LOCKED", "REPLACED"]);

export const listRoundJudgeAssignmentsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer/rounds/{roundId}/judge-assignments",
  operationId: "API-165",
  summary: "Ma trận phân công Giám khảo và trạng thái chấm của vòng",
  description:
    "BTC của cuộc thi xem các phân công trong vòng; status là bộ lọc tùy chọn, page/size theo phân trang chung.",
  tags: ["Chấm điểm"],
  params: z.object({ roundId: z.uuid() }),
  query: pageQuerySchema.extend({ status: assignmentStatus.optional() }),
  response: {
    status: 200,
    description: "Danh sách phân công trong phạm vi vòng thi và metadata phân trang.",
    schema: paginatedSchema(
      z.object({
        assignmentId: z.uuid(),
        submissionId: z.uuid(),
        teamId: z.uuid(),
        teamName: z.string(),
        judgeId: z.uuid(),
        judgeName: z.string(),
        status: assignmentStatus,
        dueAt: z.iso.datetime().nullable(),
        scoreId: z.uuid().nullable(),
        scoreStatus: z.enum(["DRAFT", "LOCKED", "UNLOCKED"]).nullable(),
      }),
    ),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});
