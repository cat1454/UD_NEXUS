import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";

export const listCompetitionJudgesEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer/competitions/{competitionId}/judges",
  operationId: "API-97",
  summary: "Xem hội đồng chấm và tình trạng COI",
  description:
    "Chỉ thành viên BTC của cuộc thi được xem danh sách invitation JUDGE. Identity chỉ có sau khi người nhận chấp nhận lời mời; coiDeclared lấy từ marker khai báo riêng.",
  tags: ["Chấm điểm"],
  params: z.object({ competitionId: z.uuid() }),
  response: {
    status: 200,
    description: "Trạng thái lời mời, khai báo COI và số phân công hiện hiệu lực.",
    schema: z.array(
      z.object({
        invitationId: z.uuid(),
        judgeId: z.uuid().nullable(),
        name: z.string().nullable(),
        invitationStatus: z.enum(["PENDING", "ACCEPTED", "REVOKED", "EXPIRED"]),
        coiDeclared: z.boolean(),
        conflictTeamIds: z.array(z.uuid()),
        conflictFaculties: z.array(z.string()),
        facultyReviews: z.array(
          z.object({
            teamId: z.uuid(),
            status: z.enum(["PENDING_REVIEW", "CONFLICT", "CLEARED"]),
            reviewedAt: z.iso.datetime().nullable(),
            reviewedById: z.uuid().nullable(),
            reason: z.string().nullable(),
            evidence: z.string().nullable(),
            reviewedMemberCount: z.number().int().nonnegative().nullable(),
          }),
        ),
        assignmentCount: z.number().int().nonnegative(),
        openAssignmentCount: z.number().int().nonnegative(),
      }),
    ),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});
