import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
export const trialEndpoint = defineEndpoint({
  method: "post",
  operationId: "API-88",
  path: "/api/v1/organizer/competitions/{competitionId}/drop-sessions",
  tags: ["Phiên ghép đội"],
  summary: "Mở phiên thử cho BTC hoặc Admin",
  description:
    "Phiên thử không tính vào N11. COLLECTING tính từ startsAt, sau 120 giây ghép phòng, 30 giây ghép, 480 giây thảo luận và 90 giây chọn.",
  params: z.object({ competitionId: z.uuid() }),
  body: z.strictObject({
    isTrial: z.literal(true),
    startsInSeconds: z.int().min(0).max(600).default(0),
    prompt: z.string().trim().min(1).optional(),
  }),
  response: {
    status: 201,
    description: "Đã tạo phiên thử",
    schema: z.object({
      sessionId: z.uuid(),
      isTrial: z.literal(true),
      startsAt: z.iso.datetime(),
      status: z.literal("COLLECTING"),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
  ],
});
