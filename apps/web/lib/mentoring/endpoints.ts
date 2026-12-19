import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";

const maxSessionsSchema = z.number().int().min(1).max(32767);

export const configureRoundMentoringEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/organizer/rounds/{roundId}/mentoring",
  operationId: "API-94",
  summary: "Cấu hình chế độ cố vấn của vòng",
  description:
    "Chỉ thành viên BTC còn hiệu lực của đơn vị sở hữu cuộc thi được bật/tắt cố vấn và đặt hạn mức buổi tối đa mỗi đội mỗi vòng (rounds.mentoring_enabled, rounds.mentor_sessions_per_team).",
  tags: ["Cố vấn"],
  params: z.object({ roundId: z.uuid() }),
  body: z
    .strictObject({
      enabled: z.boolean(),
      maxSessionsPerTeam: maxSessionsSchema.nullable().optional(),
    })
    .superRefine((value, ctx) => {
      if (
        value.enabled &&
        (value.maxSessionsPerTeam === null || value.maxSessionsPerTeam === undefined)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["maxSessionsPerTeam"],
          message: "Khi bật cố vấn, phải đặt hạn mức buổi tối đa mỗi đội (>= 1).",
        });
      }
      if (
        !value.enabled &&
        value.maxSessionsPerTeam !== null &&
        value.maxSessionsPerTeam !== undefined
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["maxSessionsPerTeam"],
          message: "Khi tắt cố vấn, maxSessionsPerTeam phải để null hoặc bỏ trống.",
        });
      }
    }),
  response: {
    status: 200,
    description: "Cấu hình cố vấn đã được cập nhật.",
    schema: z.object({
      roundId: z.uuid(),
      mentoringEnabled: z.boolean(),
      maxSessionsPerTeam: z.number().int().nullable(),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "VALIDATION_ERROR",
    "FORBIDDEN",
    "NOT_FOUND",
  ],
});

export const listCompetitionMentorsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer/competitions/{competitionId}/mentors",
  operationId: "API-169",
  summary: "Danh sách Cố vấn và lời mời Cố vấn của cuộc thi",
  description:
    "Chỉ thành viên BTC của cuộc thi được xem danh sách lời mời MENTOR (phục vụ SC-27). mentorId và name chỉ có sau khi người nhận chấp nhận lời mời.",
  tags: ["Cố vấn"],
  params: z.object({ competitionId: z.uuid() }),
  response: {
    status: 200,
    description: "Trạng thái lời mời và số lịch cố vấn BOOKED chưa diễn ra.",
    schema: z.array(
      z.object({
        invitationId: z.uuid(),
        mentorId: z.uuid().nullable(),
        name: z.string().nullable(),
        invitationStatus: z.enum(["PENDING", "ACCEPTED", "REVOKED", "EXPIRED"]),
        upcomingBookingCount: z.number().int().nonnegative(),
      }),
    ),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});
