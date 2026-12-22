import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";
import { organizerN11StatsSchema } from "@/lib/admin/n11-statistics/endpoints";

export const organizerCompetitionStatsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer/competitions/{competitionId}/stats",
  operationId: "API-108",
  summary: "Chỉ số hiệu quả của cuộc thi",
  description: "Chỉ thành viên BTC đang hoạt động của đơn vị sở hữu cuộc thi.",
  tags: ["Ban tổ chức"],
  params: z.object({ competitionId: z.uuid() }),
  response: {
    status: 200,
    description: "Các chỉ số N11 và thông tin chất lượng dữ liệu của cuộc thi",
    schema: organizerN11StatsSchema,
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});
