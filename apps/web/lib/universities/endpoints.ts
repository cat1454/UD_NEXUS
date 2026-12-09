import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const UNIVERSITY_TAGS = ["Danh mục"] as const;

export const universityItemSchema = z.object({
  id: z.uuid(),
  code: z.string().meta({ example: "DUT" }),
  name: z.string().meta({ example: "Trường Đại học Bách khoa - Đại học Đà Nẵng" }),
});

export const listUniversitiesEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/universities",
  operationId: "API-15",
  summary: "Danh sách trường thành viên ĐHĐN",
  description:
    "Trả danh mục các trường thành viên đang hoạt động dùng cho form khai báo và bộ lọc quản trị tên miền (QT1, U02, A02).",
  tags: UNIVERSITY_TAGS,
  response: {
    status: 200,
    description: "Danh sách trường thành viên đang kích hoạt",
    schema: z.array(universityItemSchema),
  },
});
