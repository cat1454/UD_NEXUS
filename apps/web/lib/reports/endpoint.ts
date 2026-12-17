import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

export const createReportEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/reports",
  operationId: "API-69",
  summary: "Báo cáo nội dung vi phạm",
  description: [
    "Mỗi tài khoản chỉ báo cáo một lần cho cùng nội dung. Áp dụng giới hạn 20 báo cáo/giờ/tài khoản.",
    "Hỗ trợ FEED_POST và FEED_COMMENT mà người gọi được đọc, tin DROP_MESSAGE trong phòng của người gọi và tin SAVED_CONNECTION_MESSAGE trong kênh mà người gọi là một trong hai bên; kênh SAVED có thể OPEN, CLOSED hoặc EXPIRED. Tin FEED_CONNECTION_MESSAGE sẽ bổ sung theo T-104; hiện không nhận trong input. Target không tồn tại, đã ẩn, hết hạn lưu hoặc ngoài quyền đều trả cùng 404 NOT_FOUND.",
    "Khi có báo cáo thứ ba từ tài khoản đã xác minh, nội dung bị ẩn và các báo cáo chuyển AUTO_HIDDEN. Snapshot chỉ được trả cho quy trình kiểm duyệt, không trả trong response này.",
  ].join("\n\n"),
  tags: ["Kiểm duyệt"],
  body: z.strictObject({
    targetType: z.enum(["FEED_POST", "FEED_COMMENT", "DROP_MESSAGE", "SAVED_CONNECTION_MESSAGE"]),
    targetId: z.uuid(),
    reason: z.enum(["SPAM", "HARASSMENT", "PERSONAL_INFO", "IDEA_THEFT", "INAPPROPRIATE", "OTHER"]),
    note: z.string().trim().optional(),
  }),
  response: {
    status: 201,
    description: "Báo cáo đã ghi nhận; chỉ trả mã báo cáo và trạng thái.",
    schema: z.object({ id: z.uuid(), status: z.enum(["OPEN", "AUTO_HIDDEN"]) }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "ANON_RESTRICTED",
    "VALIDATION_ERROR",
    "NOT_FOUND",
    "REPORT_DUPLICATE",
    "RATE_LIMITED",
  ],
});
