import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const RESULTS_TAGS = ["Công bố kết quả"] as const;

export const publishRoundResultsEndpoint = defineEndpoint({
  method: "post",
  operationId: "API-104",
  path: "/api/v1/organizer/rounds/{roundId}/results/publish",
  tags: RESULTS_TAGS,
  summary: "Công bố hoặc hẹn giờ công bố kết quả vòng thi",
  description:
    "Thân rỗng: công bố ngay trong một giao dịch (Lớp 1, Lớp 2, audit, Outbox), lỗi ở bất kỳ bước nào thì hoàn tác và vòng giữ STAGED (QT10). Có `publishAt` ở tương lai: ghi giờ hẹn vào `rounds.results_publish_at` (202), Worker dựng lịch BullMQ từ CSDL; gửi lại với giờ khác thì đổi giờ. Gửi `{ cancelSchedule: true }` để hủy lịch, trả 200 CANCELLED và giữ kết quả STAGED. Header tùy chọn `Idempotency-Key` (8–128 ký tự `A-Z a-z 0-9 . _ : -`): gửi lặp cùng khóa và cùng nội dung trong 24 giờ nhận lại đúng phản hồi thành công trước đó kèm header `Idempotent-Replayed: true`.",
  params: z.object({ roundId: z.uuid() }),
  body: z
    .union([
      z.strictObject({ publishAt: z.iso.datetime({ offset: true }).optional() }),
      z.strictObject({ cancelSchedule: z.literal(true) }),
    ])
    .optional(),
  response: {
    status: 200,
    description: "Đã công bố",
    schema: z.union([
      z.object({
        status: z.literal("PUBLISHED"),
        roundId: z.uuid(),
        publishedAt: z.iso.datetime(),
        resultCount: z.int().min(1),
      }),
      z.object({ status: z.literal("CANCELLED"), roundId: z.uuid() }),
    ]),
  },
  alternateResponses: [
    {
      status: 202,
      description: "Đã hẹn giờ công bố",
      schema: z.object({
        status: z.literal("SCHEDULED"),
        roundId: z.uuid(),
        publishAt: z.iso.datetime(),
      }),
    },
  ],
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
    "RESULTS_ALREADY_PUBLISHED",
  ],
});
