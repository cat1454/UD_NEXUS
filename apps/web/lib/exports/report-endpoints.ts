import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const params = z.object({ competitionId: z.uuid() });
const query = z.object({ roundId: z.uuid() });

export const exportCompetitionReportEndpoint = defineEndpoint({
  method: "get",
  operationId: "API-107",
  path: "/api/v1/organizer/competitions/{competitionId}/exports/report.xlsx",
  tags: ["Tổ chức cuộc thi"],
  summary: "Xuất báo cáo Excel cấp trường",
  description:
    "Xuất danh sách đội, tỷ lệ ghép đội liên trường và điểm chi tiết theo vòng; chỉ BTC của đơn vị sở hữu cuộc thi được tải tệp.",
  params,
  query,
  response: {
    status: 200,
    description: "Báo cáo Excel (.xlsx)",
    content: {
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
        schema: { type: "string", format: "binary" },
      },
    },
    headers: z.object({
      "Cache-Control": z.string(),
      "Content-Disposition": z.string(),
      "X-Content-Type-Options": z.literal("nosniff"),
    }),
  },
  errors: ["UNAUTHENTICATED", "FORBIDDEN", "NOT_FOUND", "SCORING_INCOMPLETE"],
});
