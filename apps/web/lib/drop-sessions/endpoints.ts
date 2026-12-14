import { DROP_AXES } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const DROP_SESSION_TAGS = ["Phiên ghép đội"] as const;

export const DROP_SESSION_STATUSES = [
  "SCHEDULED",
  "COLLECTING",
  "MATCHING",
  "DISCUSSING",
  "CHOOSING",
  "CLOSED",
  "POSTPONED",
] as const;

export type DropSessionStatus = (typeof DROP_SESSION_STATUSES)[number];

export const DROP_REGISTRATION_KINDS = ["INDIVIDUAL", "TEAM"] as const;

export type DropRegistrationKind = (typeof DROP_REGISTRATION_KINDS)[number];

export const DROP_FILTER_STATUSES = ["PENDING", "ACCEPTED", "REJECTED"] as const;

export type DropFilterStatus = (typeof DROP_FILTER_STATUSES)[number];

export const dropSessionMyRegistrationSchema = z.object({
  registrationId: z.uuid(),
  kind: z.enum(DROP_REGISTRATION_KINDS),
  teamId: z.uuid().nullable(),
  primaryAxis: z.enum(DROP_AXES),
  secondaryAxis: z.enum(DROP_AXES).nullable(),
  filterStatus: z.enum(DROP_FILTER_STATUSES),
  confirmedAt: z.string().nullable().meta({ format: "date-time" }),
});

export const dropSessionListItemSchema = z
  .object({
    sessionId: z.uuid(),
    competitionId: z.uuid(),
    startsAt: z.string().meta({ format: "date-time" }),
    batch: z.number().int().min(0).max(1),
    status: z.enum(DROP_SESSION_STATUSES),
    prompt: z.string().optional().meta({
      description: "Đề bài phiên ghép đội (chỉ trả về khi người dùng đã đăng nhập).",
    }),
    myRegistration: dropSessionMyRegistrationSchema.nullable().optional().meta({
      description:
        "Thông tin đăng ký của người dùng hiện tại cho phiên này (chỉ trả về khi đã đăng nhập).",
    }),
  })
  .meta({ id: "DropSessionListItem" });

export const listDropSessionsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/drop-sessions",
  operationId: "API-45",
  summary: "Danh sách Phiên ghép đội công khai",
  description: [
    "Lấy danh sách Phiên ghép đội chính thức (`isTrial = false`) thuộc các cuộc thi từ trạng thái `PUBLISHED` trở đi (không lộ phiên của cuộc thi `DRAFT`) (N01, G01, QT4).",
    "Khách vãng lai chỉ nhận thông tin lịch và trạng thái. Người dùng đã đăng nhập nhận thêm `prompt` và `myRegistration`.",
  ].join("\n\n"),
  tags: DROP_SESSION_TAGS,
  query: z
    .object({
      competitionId: z.uuid().optional().meta({
        description: "Lọc theo mã cuộc thi (UUIDv7).",
      }),
      from: z.iso.datetime({ offset: true }).optional().meta({
        description:
          "Mốc thời gian bắt đầu tối thiểu (ISO-8601 có múi giờ, ví dụ `Z` hoặc `+07:00`).",
        example: "2026-12-10T00:00:00.000Z",
      }),
      to: z.iso.datetime({ offset: true }).optional().meta({
        description: "Mốc thời gian bắt đầu tối đa (ISO-8601 có múi giờ, ví dụ `Z` hoặc `+07:00`).",
        example: "2026-12-31T23:59:59.000Z",
      }),
    })
    .superRefine((value, ctx) => {
      if (
        value.from !== undefined &&
        value.to !== undefined &&
        new Date(value.from).getTime() > new Date(value.to).getTime()
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["to"],
          message: "Thời điểm kết thúc `to` phải lớn hơn hoặc bằng `from`.",
        });
      }
    }),
  response: {
    status: 200,
    description: "Danh sách Phiên ghép đội sắp xếp theo thời gian bắt đầu tăng dần",
    schema: z.array(dropSessionListItemSchema),
  },
  errors: ["ACCOUNT_SUSPENDED"],
});
