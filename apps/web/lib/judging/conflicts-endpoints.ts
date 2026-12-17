import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const conflictSchema = z.object({
  teamId: z.uuid().nullable(),
  faculty: z.string().nullable(),
  kind: z.enum(["SAME_FACULTY", "SUPERVISOR", "OTHER"]),
  reason: z.string(),
});

const conflictTeamSchema = z.object({ teamId: z.uuid(), name: z.string() });

export const getJudgeConflictsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/judge/competitions/{competitionId}/conflicts",
  operationId: "API-109-GET",
  summary: "Xem xung đột lợi ích của Giám khảo",
  description:
    "Chỉ Giám khảo có lời mời ACCEPTED trong cuộc thi được xem khai báo của chính mình và danh sách đội rút gọn.",
  tags: ["Chấm điểm"],
  params: z.object({ competitionId: z.uuid() }),
  response: {
    status: 200,
    description: "Khai báo xung đột của Giám khảo và danh sách đội của cuộc thi",
    schema: z.object({
      conflicts: z.array(conflictSchema),
      teams: z.array(conflictTeamSchema),
    }),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});
