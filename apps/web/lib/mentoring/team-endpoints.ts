// Hợp đồng API-42, API-43, API-44 và API-160 (U09, T-094): phía đội thi của lịch cố vấn.
import { pageQuerySchema, paginatedSchema } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const bookingStatusSchema = z.enum(["BOOKED", "DONE", "CANCELLED"]);

const quotaSchema = z.object({
  roundId: z.uuid(),
  roundName: z.string(),
  maxSessions: z.number().int().positive(),
  usedSessions: z.number().int().nonnegative(),
  remainingSessions: z.number().int().nonnegative(),
});

const availableSlotSchema = z.object({
  slotId: z.uuid(),
  roundId: z.uuid().meta({ description: "Vòng sẽ ghi vào lịch hẹn nếu đặt khung giờ này." }),
  mentorId: z.uuid(),
  mentorName: z.string(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
});

const teamBookingSchema = z.object({
  bookingId: z.uuid(),
  slotId: z.uuid(),
  roundId: z.uuid(),
  roundName: z.string(),
  mentorName: z.string(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  location: z.string().nullable(),
  status: bookingStatusSchema,
});

export const availableMentorSlotsSchema = z.object({
  teamId: z.uuid(),
  rounds: z.array(quotaSchema),
  slots: z.array(availableSlotSchema),
});
export const teamMentorBookingsSchema = paginatedSchema(teamBookingSchema);
export const teamMentorFeedbacksSchema = z.array(
  z.object({
    feedbackId: z.uuid(),
    bookingId: z.uuid(),
    roundId: z.uuid(),
    roundName: z.string(),
    mentorName: z.string(),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    content: z.string(),
    createdAt: z.iso.datetime(),
  }),
);

export type AvailableMentorSlots = z.output<typeof availableMentorSlotsSchema>;
export type TeamMentorBooking = z.output<typeof teamBookingSchema>;
export type TeamMentorFeedback = z.output<typeof teamMentorFeedbacksSchema>[number];

const teamParams = z.object({ teamId: z.uuid() });

export const listAvailableMentorSlotsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/competitions/{competitionId}/mentor-slots",
  operationId: "API-42",
  summary: "Xem khung giờ cố vấn còn trống",
  description:
    "Chỉ thành viên đang hoạt động của một đội trong cuộc thi được xem; người khác nhận 404. Trả khung giờ chưa bắt đầu, chưa có lịch BOOKED/DONE, của Cố vấn còn hiệu lực, ở vòng đang OPEN mà đội được dự, không trùng giờ với buổi khác của đội, kèm hạn mức từng vòng. Địa điểm hoặc liên kết họp chỉ hiện sau khi đặt (API-160).",
  tags: ["Cố vấn"],
  params: z.object({ competitionId: z.uuid() }),
  query: z.object({
    roundId: z.uuid().optional(),
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
  }),
  response: {
    status: 200,
    description: "Khung giờ trống và số buổi còn lại của đội.",
    schema: availableMentorSlotsSchema,
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "VALIDATION_ERROR", "NOT_FOUND"],
});

export const createTeamMentorBookingEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/teams/{teamId}/mentor-bookings",
  operationId: "API-43-POST",
  summary: "Đặt lịch cố vấn",
  description:
    "Thành viên đội đặt một khung giờ chưa bắt đầu. Khung giờ chung của cuộc thi ghi vòng đang OPEN vào lịch hẹn. Hạn mức tính BOOKED và DONE, kiểm trong cùng giao dịch dưới khóa cuộc thi và khóa đội. Vượt hạn mức trả 409 MENTOR_QUOTA_EXCEEDED, khung đã có lịch hoặc trùng giờ với buổi khác của đội trả 409 CONFLICT. Đội và Cố vấn được nhắc một lần trước giờ hẹn 1 giờ.",
  tags: ["Cố vấn"],
  params: teamParams,
  body: z.strictObject({ slotId: z.uuid() }),
  response: { status: 201, description: "Đã đặt lịch (BOOKED).", schema: teamBookingSchema },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "VALIDATION_ERROR",
    "NOT_FOUND",
    "ROUND_NOT_OPEN",
    "MENTOR_QUOTA_EXCEEDED",
    "CONFLICT",
  ],
});

export const cancelTeamMentorBookingEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/teams/{teamId}/mentor-bookings/{bookingId}",
  operationId: "API-43-DELETE",
  summary: "Hủy lịch cố vấn",
  description:
    "Thành viên đội hủy lịch BOOKED trước giờ bắt đầu; lịch chuyển CANCELLED, trả lại khung giờ và lượt đặt. Hủy lại lịch đã CANCELLED vẫn trả 204. Lịch DONE hoặc đã tới giờ trả 409 CONFLICT để giữ căn cứ xung đột lợi ích (QT9).",
  tags: ["Cố vấn"],
  params: teamParams.extend({ bookingId: z.uuid() }),
  response: { status: 204, description: "Lịch hẹn đã hủy." },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "VALIDATION_ERROR",
    "NOT_FOUND",
    "CONFLICT",
  ],
});

export const listTeamMentorBookingsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/teams/{teamId}/mentor-bookings",
  operationId: "API-160",
  summary: "Danh sách lịch hẹn cố vấn của đội",
  description:
    "Chỉ thành viên đang hoạt động của đội được xem. Lịch đã hủy không trả địa điểm hoặc liên kết họp.",
  tags: ["Cố vấn"],
  params: teamParams,
  query: pageQuerySchema.extend({
    roundId: z.uuid().optional(),
    status: bookingStatusSchema.optional(),
  }),
  response: {
    status: 200,
    description: "Lịch hẹn của đội, giờ mới nhất trước.",
    schema: teamMentorBookingsSchema,
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "VALIDATION_ERROR", "NOT_FOUND"],
});

export const listTeamMentorFeedbacksEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/teams/{teamId}/mentor-feedbacks",
  operationId: "API-44",
  summary: "Xem biên bản góp ý cố vấn",
  description: "Chỉ thành viên đang hoạt động của đội được xem góp ý theo từng buổi.",
  tags: ["Cố vấn"],
  params: teamParams,
  query: z.object({ roundId: z.uuid().optional() }),
  response: {
    status: 200,
    description: "Biên bản góp ý của đội, buổi mới nhất trước.",
    schema: teamMentorFeedbacksSchema,
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "VALIDATION_ERROR", "NOT_FOUND"],
});
