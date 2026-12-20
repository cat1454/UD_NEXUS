import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

export const deleteOrganizerRoundEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/organizer/rounds/{roundId}",
  operationId: "API-154",
  summary: "Xóa vòng thi chưa có dữ liệu liên kết",
  description:
    "Chỉ LEAD của đơn vị sở hữu được xóa vòng UPCOMING chưa có bài nộp, phân công, kết quả hoặc cấu hình cố vấn. Có tham chiếu trả RESOURCE_IN_USE bất kể trạng thái; đánh lại số thứ tự các vòng sau trong cùng giao dịch (QT12).",
  tags: ["Cổng Ban Tổ Chức"],
  params: z.object({ roundId: z.uuid().transform((value) => value.toLowerCase()) }),
  response: { status: 204, description: "Đã xóa vòng thi" },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CONSENT_REQUIRED",
    "CSRF_INVALID",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
    "RESOURCE_IN_USE",
  ],
});

const updateRoundStatusBodySchema = z.strictObject({
  status: z.enum(["OPEN", "CLOSED", "JUDGING", "DONE"]),
});

export const updateOrganizerRoundStatusEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/organizer/rounds/{roundId}/status",
  operationId: "API-87",
  summary: "Mở/đóng vòng thi và chuyển đội đi tiếp",
  description:
    "Chuyển vòng theo thứ tự UPCOMING → OPEN → CLOSED → JUDGING → DONE. Chỉ đóng vòng tại hoặc sau submissionDeadline. Khi chuyển sang JUDGING, kiểm tra bản chính thức đã được kiểm tra lại liên kết và mỗi bài có ít nhất hai Giám khảo hợp lệ. Chỉ chuyển DONE sau khi toàn bộ kết quả vòng đã PUBLISHED. Vòng sau chỉ cho đội có kết quả ADVANCED PUBLISHED ở vòng liền trước khởi tạo hoặc sửa hồ sơ.",
  tags: ["Cổng Ban Tổ Chức"],
  params: z.object({ roundId: z.uuid().transform((value) => value.toLowerCase()) }),
  body: updateRoundStatusBodySchema,
  response: {
    status: 200,
    description: "Trạng thái vòng đã được chuyển",
    schema: z.object({
      roundId: z.uuid(),
      status: z.enum(["OPEN", "CLOSED", "JUDGING", "DONE"]),
      competitionStatus: z.string(),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CONSENT_REQUIRED",
    "CSRF_INVALID",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
    "MIN_JUDGES_REQUIRED",
  ],
});
