import { pageQuerySchema, paginatedSchema } from "@ud-nexus/core";
import { z } from "zod";

import {
  COMPETITION_STATUSES,
  COMPETITION_TEMPLATES,
  competitionCardSchema,
} from "@/lib/competitions/endpoints";
import { defineEndpoint } from "@/lib/api/endpoint";

const organizerCompetitionStatus = z.enum(COMPETITION_STATUSES);

export const organizerCompetitionItemSchema = competitionCardSchema
  .extend({ status: organizerCompetitionStatus })
  .meta({ id: "OrganizerCompetitionItem" });

export const listOrganizerCompetitionsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer/competitions",
  operationId: "API-82",
  summary: "Danh sách cuộc thi của đơn vị",
  description: [
    "Chỉ thành viên LEAD/COLLABORATOR còn hiệu lực của `unitId` được xem cuộc thi thuộc đơn vị đó (QT2).",
    "Lọc tùy chọn theo status; phân trang theo quy ước chung. Sắp xếp registrationDeadline tăng dần, sau đó createdAt giảm dần và id tăng dần.",
    "Danh sách dùng cùng các trường với thẻ cuộc thi công khai và cho phép thêm trạng thái DRAFT.",
  ].join("\n\n"),
  tags: ["Cổng Ban Tổ Chức"],
  query: pageQuerySchema.extend({
    unitId: z.uuid().transform((value) => value.toLowerCase()),
    status: organizerCompetitionStatus.optional(),
  }),
  response: {
    status: 200,
    description: "Danh sách cuộc thi trong đơn vị, có phân trang",
    schema: paginatedSchema(organizerCompetitionItemSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});

const isoDateTime = z.iso.datetime({ offset: true });

const competitionRoundInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  opensAt: isoDateTime,
  deadlineAt: isoDateTime,
  judgingDeadlineAt: isoDateTime.nullable(),
});

const rubricInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().nullable(),
  priority: z.number().int().min(1).max(5),
});

const dropScheduleInputSchema = z.object({ startsAt: isoDateTime });

export const createCompetitionBodySchema = z
  .strictObject({
    unitId: z.uuid().transform((value) => value.toLowerCase()),
    template: z.enum(COMPETITION_TEMPLATES),
    title: z.string().trim().min(1).max(255),
    slug: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[A-Za-z0-9_-]+$/)
      .transform((value) => value.toLowerCase()),
    field: z.string().trim().max(50).nullable(),
    registrationDeadline: isoDateTime,
    teamSizeMin: z.number().int().min(1).max(32767),
    teamSizeMax: z.number().int().min(1).max(32767),
    minUniversities: z.number().int().min(1).max(32767),
    rounds: z.array(competitionRoundInputSchema).max(32767),
    rubric: z.array(rubricInputSchema).min(3).max(5),
    dropPrompt: z.string().trim().min(1),
    dropQuestions: z.array(z.string().trim().min(1)),
    dropSchedule: z.array(dropScheduleInputSchema).optional(),
  })
  .superRefine((input, context) => {
    if (input.teamSizeMin > input.teamSizeMax) {
      context.addIssue({
        code: "custom",
        path: ["teamSizeMax"],
        message: "Sĩ số tối đa phải lớn hơn hoặc bằng sĩ số tối thiểu.",
      });
    }
    if (input.minUniversities > input.teamSizeMax) {
      context.addIssue({
        code: "custom",
        path: ["minUniversities"],
        message: "Số trường tối thiểu không thể vượt sĩ số tối đa của đội.",
      });
    }

    for (const [index, round] of input.rounds.entries()) {
      const opensAt = Date.parse(round.opensAt);
      const deadlineAt = Date.parse(round.deadlineAt);
      const judgingDeadlineAt =
        round.judgingDeadlineAt === null ? null : Date.parse(round.judgingDeadlineAt);
      if (opensAt >= deadlineAt) {
        context.addIssue({
          code: "custom",
          path: ["rounds", index, "deadlineAt"],
          message: "Hạn nộp vòng thi phải sau thời điểm mở vòng.",
        });
      }
      if (judgingDeadlineAt !== null && judgingDeadlineAt < deadlineAt) {
        context.addIssue({
          code: "custom",
          path: ["rounds", index, "judgingDeadlineAt"],
          message: "Hạn chấm phải bằng hoặc sau hạn nộp bài.",
        });
      }
      const previous = input.rounds[index - 1];
      if (
        previous !== undefined &&
        (Date.parse(previous.opensAt) > opensAt || Date.parse(previous.deadlineAt) > deadlineAt)
      ) {
        context.addIssue({
          code: "custom",
          path: ["rounds", index, "opensAt"],
          message: "Các vòng phải được gửi theo thứ tự thời gian mở vòng.",
        });
      }
    }

    const priorities = input.rubric.map((criterion) => criterion.priority);
    if (
      new Set(priorities).size !== priorities.length ||
      Array.from({ length: input.rubric.length }, (_, index) => index + 1).some(
        (priority) => !priorities.includes(priority),
      )
    ) {
      context.addIssue({
        code: "custom",
        path: ["rubric"],
        message: "Thứ tự phá hòa phải duy nhất và liên tục từ 1 đến số tiêu chí.",
      });
    }

    const startsAt = (input.dropSchedule ?? []).map(({ startsAt: value }) => Date.parse(value));
    if (
      startsAt.some((value) => {
        const local = new Date(value + 7 * 60 * 60_000);
        return (
          local.getUTCHours() !== 20 ||
          local.getUTCMinutes() !== 0 ||
          local.getUTCSeconds() !== 0 ||
          local.getUTCMilliseconds() !== 0
        );
      })
    ) {
      context.addIssue({
        code: "custom",
        path: ["dropSchedule"],
        message: "Phiên chính phải bắt đầu lúc 20:00 giờ Việt Nam.",
      });
    }
    if (new Set(startsAt).size !== startsAt.length) {
      context.addIssue({
        code: "custom",
        path: ["dropSchedule"],
        message: "Thời điểm phiên ghép đội không được trùng nhau.",
      });
    }
    if (startsAt.some((value, index) => index > 0 && startsAt[index - 1]! > value)) {
      context.addIssue({
        code: "custom",
        path: ["dropSchedule"],
        message: "Lá»‹ch phiÃªn ghÃ©p Ä‘á»™i pháº£i theo thá»© tá»± thá»i gian tÄƒng dáº§n.",
      });
    }
  });

export const createOrganizerCompetitionEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/competitions",
  operationId: "API-83",
  summary: "Khởi tạo cuộc thi từ biểu mẫu",
  description: [
    "LEAD hoặc COLLABORATOR còn hiệu lực của đơn vị APPROVED tạo competition DRAFT cùng vòng thi, tiêu chí chấm và lịch Phiên ghép đội trong một transaction (B01, QT2, QT4, QT12).",
    "Các giá trị của template được gửi tường minh trong body; API lưu template và cấu hình đã gửi, không tự thay bằng bộ mặc định khác.",
    "Mỗi startsAt trong dropSchedule tạo batch 0 và batch bổ sung batch 1 sau 5 phút (20:05 GMT+7); các phiên là SCHEDULED và Worker chỉ mở khi cuộc thi đã qua DRAFT.",
  ].join("\n\n"),
  tags: ["Cổng Ban Tổ Chức"],
  body: createCompetitionBodySchema,
  response: {
    status: 201,
    description: "Đã tạo cuộc thi DRAFT",
    schema: z.object({
      id: z.uuid(),
      slug: z.string(),
      title: z.string(),
      template: z.enum(COMPETITION_TEMPLATES),
      status: z.literal("DRAFT"),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CSRF_INVALID",
    "FORBIDDEN",
    "NOT_FOUND",
    "UNIT_NOT_APPROVED",
    "CONFLICT",
  ],
});

export const updateCompetitionScalarBodySchema = z
  .strictObject({
    template: z.enum(COMPETITION_TEMPLATES).optional(),
    title: z.string().trim().min(1).max(255).optional(),
    slug: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[A-Za-z0-9_-]+$/)
      .transform((value) => value.toLowerCase())
      .optional(),
    field: z.string().trim().max(50).nullable().optional(),
    registrationDeadline: isoDateTime.optional(),
    teamSizeMin: z.number().int().min(1).max(32767).optional(),
    teamSizeMax: z.number().int().min(1).max(32767).optional(),
    minUniversities: z.number().int().min(1).max(32767).optional(),
    dropPrompt: z.string().trim().min(1).optional(),
    rounds: z.array(competitionRoundInputSchema).max(32767).optional(),
    rubric: z.array(rubricInputSchema).min(3).max(5).optional(),
    dropQuestions: z.array(z.string().trim().min(1)).optional(),
    dropSchedule: z.array(dropScheduleInputSchema).optional(),
  })
  .superRefine((body, ctx) => {
    const schedule = (body.dropSchedule ?? []).map((item) => Date.parse(item.startsAt));
    if (
      schedule.some((t, i) => {
        const d = new Date(t + 7 * 3600_000);
        return (
          d.getUTCHours() !== 20 ||
          d.getUTCMinutes() !== 0 ||
          d.getUTCSeconds() !== 0 ||
          d.getUTCMilliseconds() !== 0 ||
          (i > 0 && schedule[i - 1]! >= t)
        );
      })
    )
      ctx.addIssue({
        code: "custom",
        path: ["dropSchedule"],
        message: "Lịch phải theo thứ tự và bắt đầu lúc 20:00 giờ Việt Nam.",
      });
    if (
      body.rubric &&
      (new Set(body.rubric.map((x) => x.priority)).size !== body.rubric.length ||
        body.rubric.some((x) => x.priority > body.rubric!.length))
    )
      ctx.addIssue({
        code: "custom",
        path: ["rubric"],
        message: "Thứ tự ưu tiên phải liên tục và duy nhất.",
      });
    if (
      body.rounds?.some(
        (x, i) =>
          Date.parse(x.opensAt) >= Date.parse(x.deadlineAt) ||
          (x.judgingDeadlineAt !== null &&
            Date.parse(x.judgingDeadlineAt) < Date.parse(x.deadlineAt)) ||
          (i > 0 &&
            (Date.parse(body.rounds![i - 1]!.opensAt) > Date.parse(x.opensAt) ||
              Date.parse(body.rounds![i - 1]!.deadlineAt) > Date.parse(x.deadlineAt))),
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["rounds"],
        message: "Kiểm tra thứ tự thời gian của các vòng.",
      });
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: "At least one supported field must be provided.",
  });

export const updateOrganizerCompetitionEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/organizer/competitions/{competitionId}",
  operationId: "API-84",
  summary: "Cáº­p nháº­t trÆ°á»ng cÆ¡ báº£n cuá»™c thi",
  description: [
    "Cho phÃ©p thÃ nh viÃªn LEAD/COLLABORATOR hiá»‡n hÃ nh cá»§a Ä‘Æ¡n vá»‹ cáº­p nháº­t cÃ¡c trÆ°á»ng scalar khi competition cÃ²n DRAFT.",
    "TrÆ°á»ng bá» qua giá»¯ nguyÃªn; `field: null` xÃ³a lÄ©nh vá»±c. Thay Ä‘á»•i rounds, rubric, dropQuestions vÃ  dropSchedule cÃ²n chá» chá»‘t semantics collection/ID vÃ  Ä‘Æ¡n vá»‹ trÃªn PUBLISHED chÆ°a cÃ³ quy táº¯c Ä‘Æ°á»£c xÃ¡c nháº­n.",
  ].join("\n\n"),
  tags: ["Cá»•ng Ban Tá»• Chá»©c"],
  params: z.object({ competitionId: z.uuid().transform((value) => value.toLowerCase()) }),
  body: updateCompetitionScalarBodySchema,
  response: {
    status: 200,
    description: "CÃ¡c trÆ°á»ng scalar Ä‘Ã£ Ä‘Æ°á»£c cáº­p nháº­t",
    schema: z.object({
      id: z.uuid(),
      slug: z.string(),
      title: z.string(),
      template: z.enum(COMPETITION_TEMPLATES),
      status: organizerCompetitionStatus,
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CSRF_INVALID",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
  ],
});
