import { STAFF_ROLE_REQUEST_STATUSES } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

export const createStaffRoleRequestEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/me/staff-role-requests",
  operationId: "API-205",
  summary: "Gửi yêu cầu cấp vai trò Cán bộ, giảng viên",
  description: [
    "Dành cho tài khoản đã xác minh email trường nhưng email không đủ để tự cấp vai trò: trường dùng chung một tên miền cho sinh viên và giảng viên, hoặc tài khoản xác minh từ trước (QT1, ADR-57). Quản trị viên Đại học Đà Nẵng duyệt ở API-207.",
    "409 khi chưa xác minh email trường, email là của sinh viên, tài khoản đã có quyền, còn đội thi hoặc đề tài đang mở, hoặc đã có yêu cầu đang chờ.",
  ].join("\n\n"),
  tags: ["Hồ sơ & Xác minh"],
  response: {
    status: 201,
    description: "Đã ghi nhận yêu cầu, chờ duyệt",
    schema: z.object({
      id: z.uuid(),
      status: z.enum(STAFF_ROLE_REQUEST_STATUSES),
      createdAt: z.iso.datetime(),
    }),
  },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED", "CONFLICT"],
});
