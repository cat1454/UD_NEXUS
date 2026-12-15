// Hợp đồng API-50: trạng thái phòng thảo luận, dùng để khôi phục khi tải lại (N03, QT5, QT11, T-070).
import { dropRoomDetailSchema } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

export const getDropRoomEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/drop-rooms/{roomId}",
  operationId: "API-50",
  summary: "Trạng thái phòng thảo luận (khôi phục khi tải lại)",
  description: [
    "Chỉ thành viên phòng xem được; người ngoài phòng, người đã rời phòng hoặc phòng không tồn tại đều nhận `404 NOT_FOUND`.",
    "`status`, `phaseEndsAt` và `serverTime` tính theo giờ máy chủ: 8 phút thảo luận, 1,5 phút lựa chọn.",
    "Chỉ trả bí danh, không trả họ tên, email, trường hay mã người dùng (QT5). Tin đang tạm ẩn vì bị báo cáo không trả (QT11).",
  ].join("\n\n"),
  tags: ["Phiên ghép đội"],
  params: z.object({ roomId: z.uuid() }),
  response: { status: 200, description: "Trạng thái phòng", schema: dropRoomDetailSchema },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "NOT_FOUND"],
});
