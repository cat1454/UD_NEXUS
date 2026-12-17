// Hợp đồng API-91: gia hạn nộp bài 24 giờ (B04, QT7, QT12, T-051).
import { EXTENSION_REASON_MAX_LENGTH, EXTENSION_REASON_MIN_LENGTH } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

export const extendRoundDeadlineEndpoint = defineEndpoint({
  method: "post",
  operationId: "API-91",
  path: "/api/v1/organizer/rounds/{roundId}/extensions",
  tags: ["Vòng thi"],
  summary: "Gia hạn nộp bài 24 giờ",
  description: [
    "Cộng đúng 24 giờ vào `submission_deadline`, tối đa một lần cho mỗi vòng, và chỉ trong vòng 2 giờ sau hạn chót hiện tại.",
    "Chỉ mở lại vòng đã đóng khi có mốc đóng từ hạn nộp trở đi và chưa bắt đầu chấm.",
    "Cập nhật hạn, tăng `extension_count`, ghi `audit_logs` và phát thông báo tới thành viên hiện tại của các đội được dự vòng trong cùng một giao dịch.",
    "Chỉ thành viên BTC (chưa thu hồi) của đơn vị chủ quản cuộc thi; người ngoài đơn vị nhận 404.",
  ].join("\n\n"),
  params: z.object({ roundId: z.uuid() }),
  body: z.strictObject({
    reason: z
      .string()
      .trim()
      .min(EXTENSION_REASON_MIN_LENGTH)
      .max(EXTENSION_REASON_MAX_LENGTH)
      .refine((value) => !value.includes("\u0000"), "Lý do không được chứa ký tự NUL.")
      .meta({ description: "Lý do gia hạn, lưu vào nhật ký kiểm toán." }),
  }),
  response: {
    status: 200,
    description: "Hạn nộp mới",
    schema: z.object({ newDeadlineAt: z.iso.datetime() }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
    "EXTENSION_ALREADY_USED",
  ],
});
