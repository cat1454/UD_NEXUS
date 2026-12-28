import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

export const EXTRA_AWARD_TITLE_MAX = 100;
/** Trần để một vòng không bị đổ hàng loạt giải do lỗi thao tác. */
export const MAX_EXTRA_AWARDS_PER_ROUND = 30;

const TAGS = ["Công bố kết quả"] as const;
const uuid = z.uuid().transform((value) => value.toLowerCase());
const PATH = "/api/v1/organizer/rounds/{roundId}/extra-awards";
const roundParams = z.object({ roundId: uuid });
const READ_ERRORS = [
  "UNAUTHENTICATED",
  "ACCOUNT_SUSPENDED",
  "CONSENT_REQUIRED",
  "NOT_FOUND",
] as const;
const WRITE_WHO =
  "Chỉ Chủ trì (LEAD) của cuộc thi, vì giải hiện công khai ngay; Cộng tác viên nhận 403. Cuộc thi đã lưu trữ nhận 409.";

export const extraAwardItemSchema = z.object({
  awardId: z.uuid(),
  title: z.string(),
  teamName: z.string(),
});

export const listExtraAwardsEndpoint = defineEndpoint({
  method: "get",
  path: PATH,
  operationId: "API-230",
  summary: "Giải phụ của vòng và các đội nhận được giải",
  description:
    "Thành viên BTC của cuộc thi. `teams` là mọi đội có kết quả đã công bố ở vòng, kể cả đội dừng bước; vòng chưa công bố trả hai danh sách rỗng.",
  tags: TAGS,
  params: roundParams,
  response: {
    status: 200,
    description: "Giải đã trao và các đội chọn được",
    schema: z.object({
      items: z.array(extraAwardItemSchema),
      teams: z.array(z.object({ resultId: z.uuid(), teamName: z.string() })),
    }),
  },
  errors: READ_ERRORS,
});

export const createExtraAwardEndpoint = defineEndpoint({
  method: "post",
  path: PATH,
  operationId: "API-231",
  summary: "Trao giải phụ cho một đội",
  description: `${WRITE_WHO} Kết quả của đội phải đã công bố. Một đội nhận được nhiều giải phụ, không trùng tên; mỗi vòng tối đa ${MAX_EXTRA_AWARDS_PER_ROUND} giải. Thành viên của đội lúc công bố nhận thông báo.`,
  tags: TAGS,
  params: roundParams,
  body: z.strictObject({
    resultId: uuid,
    title: z
      .string()
      .transform((value) => value.trim().replace(/\s+/g, " "))
      .pipe(
        z
          .string()
          .min(1, "Nhập tên giải.")
          .max(EXTRA_AWARD_TITLE_MAX, `Tên giải tối đa ${EXTRA_AWARD_TITLE_MAX} ký tự.`),
      ),
  }),
  maxBodyBytes: 4096,
  response: { status: 201, description: "Đã trao giải", schema: extraAwardItemSchema },
  errors: [...READ_ERRORS, "CSRF_INVALID", "FORBIDDEN", "CONFLICT"],
});

export const deleteExtraAwardEndpoint = defineEndpoint({
  method: "delete",
  path: `${PATH}/{awardId}`,
  operationId: "API-232",
  summary: "Gỡ giải phụ trao nhầm",
  description: `${WRITE_WHO} Thông báo đã gửi không thu hồi được.`,
  tags: TAGS,
  params: roundParams.extend({ awardId: uuid }),
  response: { status: 204, description: "Đã gỡ" },
  errors: [...READ_ERRORS, "CSRF_INVALID", "FORBIDDEN", "CONFLICT"],
});
