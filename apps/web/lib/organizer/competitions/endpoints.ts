import { competitionFields } from "./input-fields";
import { pageQuerySchema, paginatedSchema } from "@ud-nexus/core";
import { z } from "zod";

import {
  COMPETITION_STATUSES,
  COMPETITION_TEMPLATES,
  competitionCardSchema,
} from "@/lib/competitions/endpoints";
import { defineEndpoint } from "@/lib/api/endpoint";
import { competitionAppearanceSchema } from "@/lib/competitions/appearance";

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
    "Thành viên của đơn vị cấp trên, ở bất kỳ cấp nào, xem được mọi cuộc thi của đơn vị bên dưới nhưng không sửa (ADR-44).",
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

const updateCompetitionRoundInputSchema = competitionRoundInputSchema.extend({
  id: z
    .uuid()
    .transform((value) => value.toLowerCase())
    .optional(),
});

const rubricInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().nullable(),
  priority: z.number().int().min(1).max(5),
});

const updateRubricInputSchema = rubricInputSchema.extend({
  id: z
    .uuid()
    .transform((value) => value.toLowerCase())
    .optional(),
});

const dropScheduleInputSchema = z.object({ startsAt: isoDateTime });

export const createCompetitionBodySchema = z
  .strictObject({
    unitId: z.uuid().transform((value) => value.toLowerCase()),
    template: z.enum(COMPETITION_TEMPLATES),
    title: competitionFields.title,
    slug: competitionFields.slug,
    field: competitionFields.field,
    registrationDeadline: isoDateTime,
    teamSizeMin: competitionFields.teamSizeMin,
    teamSizeMax: competitionFields.teamSizeMax,
    minUniversities: competitionFields.minUniversities.default(1),
    contactEmail: competitionFields.contactEmail,
    prizeStructure: competitionFields.prizeStructure,
    eligibilitySummary: competitionFields.eligibilitySummary,
    rounds: z.array(competitionRoundInputSchema).max(32767),
    rubric: z.array(rubricInputSchema).min(3).max(5),
    dropPrompt: competitionFields.dropPrompt,
    dropQuestions: competitionFields.dropQuestions,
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
        message: "Lịch phiên ghép đội phải theo thứ tự thời gian tăng dần.",
      });
    }
  });

export const createOrganizerCompetitionEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/competitions",
  operationId: "API-83",
  summary: "Khởi tạo cuộc thi từ biểu mẫu",
  description: [
    "Chỉ LEAD còn hiệu lực của đơn vị APPROVED được tạo competition DRAFT cùng vòng thi, tiêu chí chấm và lịch Phiên ghép đội trong một transaction (B01, QT2, QT4, QT12).",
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
    title: competitionFields.title.optional(),
    slug: competitionFields.slug.optional(),
    field: competitionFields.field.optional(),
    registrationDeadline: isoDateTime.optional(),
    teamSizeMin: competitionFields.teamSizeMin.optional(),
    teamSizeMax: competitionFields.teamSizeMax.optional(),
    minUniversities: competitionFields.minUniversities.optional(),
    contactEmail: competitionFields.contactEmail,
    prizeStructure: competitionFields.prizeStructure,
    eligibilitySummary: competitionFields.eligibilitySummary,
    rounds: z.array(updateCompetitionRoundInputSchema).min(1).max(32767).optional(),
    rubric: z.array(updateRubricInputSchema).min(3).max(5).optional(),
    dropPrompt: competitionFields.dropPrompt.optional(),
    dropQuestions: competitionFields.dropQuestions.optional(),
    dropSchedule: z.array(dropScheduleInputSchema).optional(),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .superRefine((body, ctx) => {
    for (const field of ["rounds", "rubric"] as const) {
      const items = body[field];
      if (items === undefined) continue;
      const ids = items.flatMap((item) => (item.id === undefined ? [] : [item.id]));
      if (new Set(ids).size !== ids.length) {
        ctx.addIssue({
          code: "custom",
          path: [field],
          message: "Không được gửi trùng ID phần tử trong cùng danh sách.",
        });
      }
    }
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
  .refine((body) => Object.keys(body).some((key) => key !== "reason"), {
    message: "At least one supported field must be provided.",
  });

export const updateOrganizerCompetitionEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/organizer/competitions/{competitionId}",
  operationId: "API-84",
  summary: "Cập nhật thông tin và cấu hình cuộc thi",
  description: [
    "Chỉ thành viên LEAD/COLLABORATOR còn hiệu lực của đơn vị được sửa khi competition vẫn ở DRAFT. Ở PUBLISHED chỉ nhận `dropSchedule` kèm `reason` bắt buộc: lịch gửi lên thay các phiên sắp tới, phiên đã qua giữ nguyên, phải còn ít nhất một phiên.",
    "Trường vắng mặt giữ nguyên; `field: null` xóa lĩnh vực. Khi có mặt, `rounds`, `rubric` và `dropQuestions` thay toàn bộ danh sách; phần tử round/criterion hiện có gửi `id` để giữ danh tính, phần tử không có `id` được tạo mới. `rounds` bắt buộc còn ít nhất một vòng; `rubric` phải có 3–5 tiêu chí; `dropQuestions: []` xóa toàn bộ câu hỏi. `null` không hợp lệ cho collection.",
    "`dropSchedule` vắng mặt giữ nguyên; `[]` xóa các phiên chính còn SCHEDULED nếu chưa có đăng ký/phòng/người tham gia. Phiên đã rời SCHEDULED hoặc có tham chiếu trả 409 và rollback. Phiên phải bắt đầu trước hạn nộp bài của vòng 1, sai trả 400.",
  ].join("\n\n"),
  tags: ["Cổng Ban Tổ Chức"],
  params: z.object({ competitionId: z.uuid().transform((value) => value.toLowerCase()) }),
  body: updateCompetitionScalarBodySchema,
  response: {
    status: 200,
    description: "Các trường cơ bản đã được cập nhật",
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
    "UNIT_NOT_APPROVED",
    "CONFLICT",
    "RESOURCE_IN_USE",
  ],
});

export const getOrganizerCompetitionEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer/competitions/{competitionId}",
  operationId: "API-164",
  summary: "Xem chi tiết cuộc thi trong phạm vi ban tổ chức",
  description:
    "Thành viên LEAD/COLLABORATOR còn hiệu lực của đơn vị sở hữu xem chi tiết mọi trạng thái, gồm DRAFT, cùng vòng, tiêu chí và lịch phiên chính để chỉnh sửa.",
  tags: ["Cổng Ban Tổ Chức"],
  params: z.object({ competitionId: z.uuid().transform((value) => value.toLowerCase()) }),
  response: {
    status: 200,
    description: "Chi tiết cuộc thi trong đơn vị của thành viên hiện hành",
    schema: z.object({
      id: z.uuid(),
      slug: z.string(),
      title: z.string(),
      template: z.enum(COMPETITION_TEMPLATES),
      status: organizerCompetitionStatus,
      field: z.string().nullable(),
      registrationDeadline: isoDateTime,
      teamSizeMin: z.number().int(),
      teamSizeMax: z.number().int(),
      minUniversities: z.number().int(),
      contactEmail: z.string().nullable(),
      prizeStructure: z.string().nullable(),
      eligibilitySummary: z.string().nullable(),
      dropPrompt: z.string().nullable(),
      dropQuestions: z.array(z.string()),
      rulesFileUploaded: z.boolean(),
      bannerUploaded: z.boolean(),
      appearance: competitionAppearanceSchema,
      councilRequired: z.boolean().optional(),
      rounds: z.array(
        z.object({
          id: z.uuid(),
          seq: z.number().int(),
          name: z.string(),
          status: z.string(),
          opensAt: isoDateTime,
          deadlineAt: isoDateTime,
          judgingDeadlineAt: isoDateTime.nullable(),
          resultsPublishedAt: isoDateTime.nullable(),
          mentoringEnabled: z.boolean(),
          mentorSessionsPerTeam: z.number().int().nullable(),
        }),
      ),
      rubric: z.array(
        z.object({
          id: z.uuid(),
          name: z.string(),
          description: z.string().nullable(),
          priority: z.number().int(),
          displayOrder: z.number().int(),
        }),
      ),
      dropSchedule: z.array(
        z.object({
          id: z.uuid(),
          startsAt: isoDateTime,
          batch: z.number().int(),
          status: z.string(),
        }),
      ),
    }),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});

const competitionActionParams = z.object({
  competitionId: z.uuid().transform((value) => value.toLowerCase()),
});
const competitionStatusResponse = z.object({
  id: z.uuid(),
  slug: z.string(),
  title: z.string(),
  template: z.enum(COMPETITION_TEMPLATES),
  status: organizerCompetitionStatus,
});

export const publishOrganizerCompetitionEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/competitions/{competitionId}/publish",
  operationId: "API-85-publish",
  summary: "Phát hành cuộc thi đã cấu hình",
  description:
    "Chỉ LEAD của đơn vị APPROVED phát hành competition DRAFT sau khi cấu hình vòng, rubric, quy mô đội, ít nhất một mốc ghép đội chính còn SCHEDULED trước hạn nộp bài vòng 1 và PDF thể lệ đạt yêu cầu; không tự mở vòng thi. Bản nháp chưa đủ điều kiện trả 409, `hint` và `details.missing` nêu từng mục còn thiếu.",
  tags: ["Cổng Ban Tổ Chức"],
  params: competitionActionParams,
  response: {
    status: 200,
    description: "Competition đã chuyển từ DRAFT sang PUBLISHED",
    schema: competitionStatusResponse,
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

export const archiveOrganizerCompetitionEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/competitions/{competitionId}/archive",
  operationId: "API-85-archive",
  summary: "Lưu trữ cuộc thi đã công bố kết quả",
  description:
    "Chỉ LEAD của đơn vị lưu trữ theo cạnh RESULTS_PUBLISHED → ARCHIVED khi mọi phiên ghép đội đã CLOSED/POSTPONED; dữ liệu, tệp và audit được giữ nguyên.",
  tags: ["Cổng Ban Tổ Chức"],
  params: competitionActionParams,
  response: {
    status: 200,
    description: "Competition đã được lưu trữ",
    schema: competitionStatusResponse,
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

export const deleteOrganizerCompetitionEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/organizer/competitions/{competitionId}",
  operationId: "API-85-delete",
  summary: "Xóa bản nháp cuộc thi chưa có dữ liệu nghiệp vụ",
  description:
    "Chỉ LEAD xóa competition DRAFT chưa phát sinh tham chiếu nghiệp vụ. Phiên chính SCHEDULED chưa đăng ký được xóa cùng transaction; dữ liệu có liên kết bị từ chối theo QT12.",
  tags: ["Cổng Ban Tổ Chức"],
  params: competitionActionParams,
  response: { status: 204, description: "Đã xóa competition DRAFT" },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CSRF_INVALID",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
    "RESOURCE_IN_USE",
  ],
});

export const uploadOrganizerCompetitionRulesFileEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/organizer/competitions/{competitionId}/rules-file",
  operationId: "API-86",
  summary: "Tải lên hoặc thay thế PDF thể lệ cuộc thi",
  description:
    "Chỉ thành viên LEAD/COLLABORATOR còn hiệu lực của đơn vị sở hữu được tải PDF khi competition còn DRAFT. Multipart chỉ nhận field file, tối đa 20 MiB, tên object do máy chủ sinh; kiểm tra chữ ký và cấu trúc PDF trước khi ghi object hoặc cập nhật rulesFileKey. PDF mã hóa, không đọc được cấu trúc, có JavaScript, lệnh mở chương trình, đa phương tiện hoặc tệp đính kèm trả 400 INVALID_FILE_TYPE.",
  tags: ["Cổng Ban Tổ Chức"],
  params: competitionActionParams,
  requestContent: {
    "multipart/form-data": {
      schema: z.object({ file: z.string().meta({ format: "binary" }) }),
    },
  },
  response: {
    status: 200,
    description: "Tệp thể lệ đã được lưu và liên kết với competition",
    schema: z.object({ uploaded: z.literal(true) }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CSRF_INVALID",
    "FORBIDDEN",
    "NOT_FOUND",
    "UNIT_NOT_APPROVED",
    "CONFLICT",
    "INVALID_FILE_TYPE",
    "FILE_TOO_LARGE",
  ],
});

export const uploadOrganizerCompetitionBannerEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/organizer/competitions/{competitionId}/banner",
  operationId: "API-179",
  summary: "Tải lên hoặc thay thế ảnh bìa (banner) cuộc thi",
  description:
    "Thành viên LEAD/COLLABORATOR của đơn vị APPROVED tải ảnh bìa PNG/JPEG/WebP tối đa 5 MiB khi cuộc thi ở trạng thái DRAFT hoặc PUBLISHED.",
  tags: ["Cổng Ban Tổ Chức"],
  params: competitionActionParams,
  requestContent: {
    "multipart/form-data": {
      schema: z.object({ file: z.string().meta({ format: "binary" }) }),
    },
  },
  response: {
    status: 200,
    description: "Đã tải ảnh bìa lên thành công",
    schema: z.object({ uploaded: z.literal(true), bannerUrl: z.string() }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CSRF_INVALID",
    "FORBIDDEN",
    "NOT_FOUND",
    "UNIT_NOT_APPROVED",
    "CONFLICT",
    "INVALID_FILE_TYPE",
    "FILE_TOO_LARGE",
  ],
});

export const deleteOrganizerCompetitionBannerEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/organizer/competitions/{competitionId}/banner",
  operationId: "API-180",
  summary: "Xóa ảnh bìa (banner) cuộc thi",
  description:
    "Thành viên LEAD/COLLABORATOR của đơn vị APPROVED xóa ảnh bìa cuộc thi khi ở trạng thái DRAFT hoặc PUBLISHED.",
  tags: ["Cổng Ban Tổ Chức"],
  params: competitionActionParams,
  response: { status: 204, description: "Đã xóa ảnh bìa" },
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
