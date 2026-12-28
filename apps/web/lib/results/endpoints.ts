import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";
import { competitionAppearanceSchema } from "@/lib/competitions/appearance";

const RESULTS_TAGS = ["Công bố kết quả"] as const;

export const publishRoundResultsEndpoint = defineEndpoint({
  method: "post",
  operationId: "API-104",
  path: "/api/v1/organizer/rounds/{roundId}/results/publish",
  tags: RESULTS_TAGS,
  summary: "Công bố hoặc hẹn giờ công bố kết quả vòng thi",
  description:
    "Chỉ Chủ trì đơn vị được công bố, hẹn giờ hoặc hủy lịch; Cộng tác viên nhận 403. Thân rỗng: công bố ngay trong một giao dịch (Lớp 1, Lớp 2, audit, Outbox), lỗi ở bất kỳ bước nào thì hoàn tác và vòng giữ STAGED (QT10). Có `publishAt` ở tương lai: ghi giờ hẹn vào `rounds.results_publish_at` (202), Worker dựng lịch BullMQ từ CSDL; gửi lại với giờ khác thì đổi giờ. Gửi `{ cancelSchedule: true }` để hủy lịch, trả 200 CANCELLED và giữ kết quả STAGED. Header tùy chọn `Idempotency-Key` (UUID): gửi lặp cùng khóa và cùng nội dung trong 24 giờ nhận lại đúng phản hồi thành công trước đó kèm header `Idempotent-Replayed: true`.",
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
    "SCORES_NOT_FINALIZED",
  ],
});

const publicTeamResultSchema = z.object({
  teamName: z.string(),
  outcome: z.enum(["AWARDED", "ADVANCED"]),
  awardTitle: z.string().nullable(),
  /** Hạng huy chương BTC gắn cho giải, cùng trường với API kết quả mới ở trang chủ. */
  medal: z.enum(["GOLD", "SILVER", "BRONZE"]).nullable(),
  publicSummary: z.string().nullable(),
  /** Ảnh đội đạt giải do BTC tải lên sau khi công bố (API-229). */
  photoUrl: z.string().nullable(),
  /** Huy hiệu trường: các trường của thành viên đang ở trong đội. */
  schools: z.array(z.object({ code: z.string(), name: z.string() })),
  productLinks: z.array(z.object({ url: z.url(), host: z.string() })),
});

/** Chỉ các khóa này được xuất hiện trong phản hồi API-19 (có test khẳng định). */
export const PUBLIC_RESULTS_TEAM_KEYS = [
  "teamName",
  "outcome",
  "awardTitle",
  "medal",
  "publicSummary",
  "photoUrl",
  "schools",
  "productLinks",
] as const;

export const getPublicResultsEndpoint = defineEndpoint({
  method: "get",
  operationId: "API-19",
  path: "/api/v1/competitions/{slug}/results",
  tags: ["Công bố kết quả"],
  summary: "Bảng công bố kết quả công khai (Lớp 1)",
  description:
    "Chỉ vòng đã PUBLISHED và chỉ đội AWARDED hoặc ADVANCED; không có điểm, thứ hạng cuối hay dữ liệu riêng (Lớp 2). Không có `roundId` thì lấy vòng mới nhất đã công bố. Chưa công bố: 404 RESULTS_NOT_PUBLISHED, kèm `details.publishAt` nếu đã hẹn giờ. Phản hồi 200 cache công khai 60 giây; mọi lỗi `no-store` để không giữ 404 sau khi công bố.",
  params: z.object({ slug: z.string().min(1).max(120) }),
  query: z.object({ roundId: z.uuid().optional() }),
  response: {
    status: 200,
    description: "Danh sách đội đạt giải hoặc đi tiếp của vòng đã công bố",
    schema: z.object({
      competition: z.object({
        id: z.uuid(),
        slug: z.string(),
        title: z.string(),
        bannerUrl: z.string().nullable(),
        appearance: competitionAppearanceSchema,
      }),
      round: z.object({ id: z.uuid(), seq: z.int(), name: z.string() }),
      publishedAt: z.iso.datetime(),
      teams: z.array(publicTeamResultSchema),
      /** Giải phụ trao thêm sau khi công bố (API-231); một đội có thể có nhiều giải. */
      extraAwards: z.array(
        publicTeamResultSchema.pick({ teamName: true, schools: true }).extend({
          title: z.string(),
        }),
      ),
    }),
  },
  errors: ["NOT_FOUND", "RESULTS_NOT_PUBLISHED"],
});
