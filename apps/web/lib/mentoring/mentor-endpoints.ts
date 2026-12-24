import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";

const nullableLocationSchema = z
  .string()
  .trim()
  .max(255, "Địa điểm hoặc đường dẫn họp tối đa 255 ký tự.")
  .transform((val) => (val.length === 0 ? null : val))
  .nullable()
  .optional();

export const mentorSlotBookingSummarySchema = z.object({
  id: z.uuid(),
  teamId: z.uuid(),
  teamName: z.string(),
  status: z.enum(["BOOKED", "DONE", "CANCELLED"]),
});

export const mentorSlotSchema = z.object({
  id: z.uuid(),
  competitionId: z.uuid(),
  competitionTitle: z.string(),
  roundId: z.uuid().nullable(),
  roundName: z.string().nullable(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  location: z.string().nullable(),
  isCancelled: z.boolean(),
  hasBooking: z.boolean(),
  activeBooking: mentorSlotBookingSummarySchema.nullable(),
});

export const mentorFeedbackSummarySchema = z.object({
  id: z.uuid(),
  bookingId: z.uuid(),
  mentorId: z.uuid(),
  teamId: z.uuid(),
  content: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const mentorBookingItemSchema = z.object({
  bookingId: z.uuid(),
  slotId: z.uuid(),
  competitionId: z.uuid(),
  competitionTitle: z.string(),
  roundId: z.uuid(),
  roundName: z.string(),
  teamId: z.uuid(),
  teamName: z.string(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  location: z.string().nullable(),
  status: z.enum(["BOOKED", "DONE", "CANCELLED"]),
  createdAt: z.iso.datetime(),
  feedback: mentorFeedbackSummarySchema.nullable(),
});

export const listMentorSlotsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/mentor/slots",
  operationId: "API-114-GET",
  summary: "Danh sách khung giờ cố vấn của tôi",
  description:
    "Trả về các khung giờ cố vấn của người gọi (có thể lọc theo competitionId). Nếu truyền competitionId, người gọi phải có lời mời MENTOR đã chấp nhận và còn hiệu lực ở cuộc thi đó.",
  tags: ["Cố vấn"],
  query: z.object({
    competitionId: z.uuid().optional(),
  }),
  response: {
    status: 200,
    description: "Danh sách khung giờ cố vấn của người gọi.",
    schema: z.array(mentorSlotSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "VALIDATION_ERROR", "FORBIDDEN"],
});

export const createMentorSlotEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/mentor/slots",
  operationId: "API-114-POST",
  summary: "Tạo khung giờ cố vấn",
  description:
    "Cố vấn có lời mời MENTOR đã chấp nhận của cuộc thi tạo khung giờ trống (location được lưu vào cột meeting_link). Trả 409 CONFLICT nếu trùng giờ với khung khác chưa hủy của chính Cố vấn, kể cả ở cuộc thi khác; hai khung nối tiếp nhau thì được.",
  tags: ["Cố vấn"],
  body: z
    .strictObject({
      competitionId: z.uuid(),
      roundId: z.uuid().nullable().optional(),
      startsAt: z.iso.datetime(),
      endsAt: z.iso.datetime(),
      location: nullableLocationSchema,
    })
    .superRefine((value, ctx) => {
      if (new Date(value.endsAt).getTime() <= new Date(value.startsAt).getTime()) {
        ctx.addIssue({
          code: "custom",
          path: ["endsAt"],
          message: "Thời gian kết thúc phải sau thời gian bắt đầu.",
        });
      }
    }),
  response: {
    status: 201,
    description: "Khung giờ cố vấn đã được tạo.",
    schema: mentorSlotSchema,
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "VALIDATION_ERROR",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
  ],
});

export const updateMentorSlotEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/mentor/slots/{slotId}",
  operationId: "API-115-PATCH",
  summary: "Sửa khung giờ cố vấn",
  description:
    "Chỉ Cố vấn sở hữu khung giờ và còn quyền MENTOR ở cuộc thi mới được sửa. Trả 409 SLOT_HAS_BOOKING nếu khung giờ đã có lịch hẹn BOOKED hoặc DONE, 409 CONFLICT nếu giờ mới trùng với khung khác của chính Cố vấn.",
  tags: ["Cố vấn"],
  params: z.object({ slotId: z.uuid() }),
  body: z
    .strictObject({
      startsAt: z.iso.datetime().optional(),
      endsAt: z.iso.datetime().optional(),
      location: nullableLocationSchema,
    })
    .superRefine((value, ctx) => {
      if (
        value.startsAt === undefined &&
        value.endsAt === undefined &&
        value.location === undefined
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Cần cung cấp ít nhất một trường để cập nhật (startsAt, endsAt hoặc location).",
        });
      }
      if (
        value.startsAt !== undefined &&
        value.endsAt !== undefined &&
        new Date(value.endsAt).getTime() <= new Date(value.startsAt).getTime()
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["endsAt"],
          message: "Thời gian kết thúc phải sau thời gian bắt đầu.",
        });
      }
    }),
  response: {
    status: 200,
    description: "Khung giờ cố vấn đã được cập nhật.",
    schema: mentorSlotSchema,
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "VALIDATION_ERROR",
    "FORBIDDEN",
    "NOT_FOUND",
    "SLOT_HAS_BOOKING",
    "CONFLICT",
  ],
});

export const deleteMentorSlotEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/mentor/slots/{slotId}",
  operationId: "API-115-DELETE",
  summary: "Xóa hoặc hủy khung giờ cố vấn",
  description:
    "Chỉ Cố vấn sở hữu khung giờ mới được xóa/hủy. Trả 409 SLOT_HAS_BOOKING nếu khung giờ đã có lịch hẹn BOOKED hoặc DONE. Nếu chỉ có lịch CANCELLED thì đánh dấu is_cancelled = true để bảo toàn lịch sử.",
  tags: ["Cố vấn"],
  params: z.object({ slotId: z.uuid() }),
  response: {
    status: 204,
    description: "Khung giờ đã được xóa hoặc hủy.",
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "VALIDATION_ERROR",
    "FORBIDDEN",
    "NOT_FOUND",
    "SLOT_HAS_BOOKING",
  ],
});

export const listMentorBookingsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/mentor/bookings",
  operationId: "API-116-LIST",
  summary: "Danh sách lịch hẹn cố vấn của tôi",
  description:
    "Trả về các lịch hẹn thuộc khung giờ của Cố vấn đang đăng nhập (chỉ các cuộc thi còn quyền MENTOR hợp lệ).",
  tags: ["Cố vấn"],
  query: z.object({
    competitionId: z.uuid().optional(),
    status: z.enum(["BOOKED", "DONE", "CANCELLED"]).optional(),
  }),
  response: {
    status: 200,
    description: "Danh sách lịch hẹn cố vấn.",
    schema: z.array(mentorBookingItemSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "VALIDATION_ERROR", "FORBIDDEN"],
});

export const getMentorBookingSubmissionDraftEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/mentor/bookings/{bookingId}/submission-draft",
  operationId: "API-116-DRAFT",
  summary: "Xem bản nháp hồ sơ của đội trong buổi hẹn (chỉ đọc)",
  description:
    "Cố vấn có lịch hẹn BOOKED hoặc DONE với đội được xem bản nháp hồ sơ mới nhất của đội ở vòng tương ứng (chỉ đọc).",
  tags: ["Cố vấn"],
  params: z.object({ bookingId: z.uuid() }),
  response: {
    status: 200,
    description: "Thông tin lịch hẹn và bản nháp hồ sơ mới nhất của đội.",
    schema: z.object({
      booking: mentorBookingItemSchema,
      submission: z
        .object({
          id: z.uuid(),
          status: z.string(),
          currentVersionNo: z.number().int().nonnegative(),
          submittedVersionNo: z.number().int().positive().nullable(),
          updatedAt: z.iso.datetime(),
          fields: z.record(z.string(), z.string()),
          links: z.array(
            z.object({
              fieldKey: z.string(),
              url: z.string(),
              checkStatus: z.string().nullable(),
            }),
          ),
          files: z.array(
            z.object({
              id: z.uuid(),
              originalName: z.string(),
              mimeType: z.string(),
              sizeBytes: z.number().int().nonnegative(),
              scanStatus: z.enum(["PENDING", "CLEAN", "INFECTED"]),
              downloadUrl: z.string().nullable(),
            }),
          ),
        })
        .nullable(),
    }),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "VALIDATION_ERROR", "FORBIDDEN", "NOT_FOUND"],
});

export const createMentorFeedbackEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/mentor/bookings/{bookingId}/feedback",
  operationId: "API-117",
  summary: "Ghi biên bản góp ý cố vấn",
  description:
    "Ghi biên bản góp ý vào mentor_feedbacks và chuyển trạng thái booking sang DONE trong cùng giao dịch. Mỗi lịch hẹn chỉ có tối đa 1 biên bản; quan hệ cố vấn được giữ lại để kiểm tra xung đột lợi ích (QT9).",
  tags: ["Cố vấn"],
  params: z.object({ bookingId: z.uuid() }),
  body: z.strictObject({
    content: z
      .string()
      .trim()
      .min(1, "Nội dung biên bản góp ý không được để trống.")
      .max(5000, "Nội dung biên bản góp ý tối đa 5.000 ký tự."),
  }),
  response: {
    status: 201,
    description: "Biên bản góp ý đã được lưu và lịch hẹn chuyển sang DONE.",
    schema: mentorFeedbackSummarySchema.extend({
      bookingStatus: z.literal("DONE"),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "VALIDATION_ERROR",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
  ],
});
