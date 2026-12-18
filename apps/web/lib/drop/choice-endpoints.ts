// Hợp đồng API-51 và API-52: lựa chọn cuối phiên và kết quả phòng (N04, QT3, QT5, T-098).
import { dropChoiceBodySchema, dropChoiceSchema, dropRoomOutcomeSchema } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const TAGS = ["Phiên ghép đội"] as const;
const roomParams = z.object({ roomId: z.uuid() });

export const submitDropChoiceEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/drop-rooms/{roomId}/choice",
  operationId: "API-51",
  summary: "Gửi lựa chọn cuối phiên",
  description: [
    "Chỉ người quyết định của phòng (hai người ở phòng 1-1; Trưởng nhóm và ứng viên ở phòng Đội–ứng viên) được chọn. Dùng chung dịch vụ với sự kiện Socket.IO `submit_choice` (WS-10).",
    "Chỉ nhận trong 1,5 phút lựa chọn (theo giờ máy chủ) và đổi được tới hết hạn; gửi lại cùng lựa chọn không tạo thêm bản ghi. Phản hồi chỉ nhắc lại lựa chọn của chính người gọi, không bao giờ lộ lựa chọn của bên kia (QT5).",
    "Người ngoài phòng hoặc đã rời phòng nhận `404 NOT_FOUND`; thành viên đội không phải Trưởng nhóm nhận `403 FORBIDDEN`; ngoài giai đoạn chọn nhận `409 CHOICE_WINDOW_CLOSED`.",
  ].join("\n\n"),
  tags: TAGS,
  params: roomParams,
  body: dropChoiceBodySchema,
  response: {
    status: 200,
    description: "Đã ghi lựa chọn",
    schema: z.object({ accepted: z.literal(true), choice: dropChoiceSchema }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "NOT_FOUND",
    "CHOICE_WINDOW_CLOSED",
  ],
});

export const getDropRoomOutcomeEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/drop-rooms/{roomId}/outcome",
  operationId: "API-52",
  summary: "Kết quả phòng thảo luận",
  description: [
    "Kết quả là lựa chọn thấp hơn của hai bên (REVEAL > SAVE_CONNECTION > END; không chọn là END). REVEAL + REVEAL lập đội hoặc thêm ứng viên nếu điều kiện còn đạt khi chốt, nếu không hạ an toàn sang `CONNECTION_SAVED` hoặc `ENDED`.",
    "`revealedMembers` (họ tên thật và trường, không email, MSSV hay liên hệ) chỉ có khi `outcome` là `TEAM_FORMED` hoặc `CANDIDATE_JOINED`, gồm mọi thành viên đang hoạt động của đội kết quả trừ người xem.",
    "Phòng chưa hết giờ chọn nhận `409 CONFLICT`. Hết giờ mà Worker chưa kịp chốt thì lượt gọi này chốt thay (cùng khóa nên chỉ tạo kết quả một lần). Người ngoài phòng nhận `404 NOT_FOUND`.",
  ].join("\n\n"),
  tags: TAGS,
  params: roomParams,
  response: { status: 200, description: "Kết quả phòng", schema: dropRoomOutcomeSchema },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "NOT_FOUND", "CONFLICT"],
});
