import { z } from "zod";

export const competitionTemplateSchema = z.enum([
  "HACKATHON_48H",
  "STARTUP_3_ROUNDS",
  "DIGITAL_TRANSFORMATION",
]);

export type CompetitionTemplate = z.infer<typeof competitionTemplateSchema>;

export interface CompetitionRoundFormValue {
  name: string;
  opensAt: string;
  deadlineAt: string;
  judgingDeadlineAt: string;
}

export function formatLocalDateTime(daysAhead: number, baseMs = Date.now()): string {
  const date = new Date(baseMs + daysAhead * 86_400_000);
  date.setMinutes(0, 0, 0);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/**
 * Cấu hình vòng mặc định theo từng biểu mẫu B01, đúng thứ tự mở vòng < hạn nộp <= hạn chấm
 * và sau hạn đăng ký mặc định (+14 ngày).
 */
export function buildTemplateRounds(
  template: CompetitionTemplate,
  baseMs = Date.now(),
): CompetitionRoundFormValue[] {
  switch (template) {
    case "STARTUP_3_ROUNDS":
      return [
        {
          name: "Vòng 1: Sơ loại ý tưởng",
          opensAt: formatLocalDateTime(20, baseMs),
          deadlineAt: formatLocalDateTime(24, baseMs),
          judgingDeadlineAt: formatLocalDateTime(26, baseMs),
        },
        {
          name: "Vòng 2: Phát triển mô hình",
          opensAt: formatLocalDateTime(28, baseMs),
          deadlineAt: formatLocalDateTime(35, baseMs),
          judgingDeadlineAt: formatLocalDateTime(37, baseMs),
        },
        {
          name: "Vòng 3: Chung kết gọi vốn",
          opensAt: formatLocalDateTime(40, baseMs),
          deadlineAt: formatLocalDateTime(42, baseMs),
          judgingDeadlineAt: formatLocalDateTime(44, baseMs),
        },
      ];
    case "DIGITAL_TRANSFORMATION":
      return [
        {
          name: "Vòng 1: Đề xuất giải pháp chuyển đổi số",
          opensAt: formatLocalDateTime(20, baseMs),
          deadlineAt: formatLocalDateTime(27, baseMs),
          judgingDeadlineAt: formatLocalDateTime(29, baseMs),
        },
        {
          name: "Vòng 2: Thử nghiệm và bảo vệ chung kết",
          opensAt: formatLocalDateTime(32, baseMs),
          deadlineAt: formatLocalDateTime(36, baseMs),
          judgingDeadlineAt: formatLocalDateTime(38, baseMs),
        },
      ];
    case "HACKATHON_48H":
      return [
        {
          name: "Vòng chung kết",
          opensAt: formatLocalDateTime(20, baseMs),
          deadlineAt: formatLocalDateTime(22, baseMs),
          judgingDeadlineAt: formatLocalDateTime(23, baseMs),
        },
      ];
  }
}

export function slugifyCompetitionTitle(title: string): string {
  return title
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function stepIndexForField(fieldKey: string): number {
  switch (fieldKey) {
    case "teamSizeMin":
    case "teamSizeMax":
    case "minUniversities":
      return 1;
    case "rounds":
      return 2;
    case "rubric":
      return 3;
    case "dropPrompt":
    case "dropQuestions":
    case "dropSchedule":
      return 4;
    default:
      return 0;
  }
}

export function isVietnamTwentyHours(isoString: string): boolean {
  const date = new Date(isoString);
  if (!Number.isFinite(date.getTime())) return false;
  return date.getUTCHours() === 13 && date.getUTCMinutes() === 0;
}

export function defaultVietnamEveningDateTimeLocal(daysAhead: number): string {
  const vnNow = new Date(Date.now() + daysAhead * 86_400_000 + 7 * 3_600_000);
  const utcTwentyVn = Date.UTC(
    vnNow.getUTCFullYear(),
    vnNow.getUTCMonth(),
    vnNow.getUTCDate(),
    13,
    0,
    0,
    0,
  );
  const local = new Date(utcTwentyVn);
  return new Date(local.getTime() - local.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function toCompetitionPatchBody(draft: CompetitionDraft): Omit<CompetitionDraft, "unitId"> {
  const { unitId: _unitId, ...patchBody } = draft;
  return patchBody;
}

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const competitionRoundSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Tên vòng thi không được để trống.")
    .max(120, "Tên vòng thi tối đa 120 ký tự."),
  opensAt: z.iso.datetime(),
  deadlineAt: z.iso.datetime(),
  judgingDeadlineAt: z.iso.datetime(),
});

const rubricCriterionSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Tên tiêu chí không được để trống.")
    .max(120, "Tên tiêu chí tối đa 120 ký tự."),
  description: z.string().trim().max(2000, "Mô tả tiêu chí tối đa 2000 ký tự."),
  priority: z.number().int().min(1).max(5),
});

export const competitionDraftSchema = z
  .strictObject({
    unitId: z.uuid("Vui lòng chọn đơn vị tổ chức đã được duyệt."),
    template: competitionTemplateSchema,
    title: z
      .string()
      .trim()
      .min(3, "Tên cuộc thi cần ít nhất 3 ký tự.")
      .max(160, "Tên cuộc thi tối đa 160 ký tự."),
    slug: z
      .string()
      .trim()
      .min(3, "Đường dẫn ngắn cần ít nhất 3 ký tự.")
      .max(120, "Đường dẫn ngắn tối đa 120 ký tự.")
      .regex(SLUG_REGEX, "Đường dẫn ngắn chỉ gồm chữ thường a-z, số 0-9 và dấu gạch nối đơn."),
    field: z
      .string()
      .trim()
      .min(1, "Vui lòng nhập lĩnh vực cuộc thi.")
      .max(50, "Lĩnh vực tối đa 50 ký tự."),
    registrationDeadline: z.iso.datetime(),
    teamSizeMin: z.number().int().min(1, "Sĩ số tối thiểu từ 1.").max(20, "Sĩ số tối đa là 20."),
    teamSizeMax: z.number().int().min(1, "Sĩ số tối đa từ 1.").max(20, "Sĩ số tối đa là 20."),
    minUniversities: z
      .number()
      .int()
      .min(1, "Số trường tối thiểu từ 1.")
      .max(20, "Số trường tối đa là 20."),
    rounds: z
      .array(competitionRoundSchema)
      .min(1, "Cuộc thi cần ít nhất 1 vòng thi.")
      .max(5, "Cuộc thi tối đa 5 vòng thi."),
    rubric: z
      .array(rubricCriterionSchema)
      .min(3, "Cần từ 3 đến 5 tiêu chí chấm.")
      .max(5, "Cần từ 3 đến 5 tiêu chí chấm."),
    dropPrompt: z
      .string()
      .trim()
      .min(20, "Đề bài tình huống cần ít nhất 20 ký tự.")
      .max(2000, "Đề bài tình huống tối đa 2000 ký tự."),
    dropQuestions: z
      .array(z.string().trim().min(1, "Câu hỏi gợi mở không được để trống.").max(300))
      .max(5),
    dropSchedule: z.array(z.strictObject({ startsAt: z.iso.datetime() })).max(20),
  })
  .superRefine((value, ctx) => {
    if (value.teamSizeMin > value.teamSizeMax) {
      ctx.addIssue({
        code: "custom",
        path: ["teamSizeMax"],
        message: "Sĩ số tối đa phải lớn hơn hoặc bằng tối thiểu.",
      });
    }
    if (value.minUniversities > value.teamSizeMax) {
      ctx.addIssue({
        code: "custom",
        path: ["minUniversities"],
        message: "Số trường tối thiểu không thể vượt sĩ số tối đa.",
      });
    }
    value.rounds.forEach((round, index) => {
      if (!(round.opensAt < round.deadlineAt && round.deadlineAt <= round.judgingDeadlineAt)) {
        ctx.addIssue({
          code: "custom",
          path: ["rounds", index],
          message: "Lịch vòng cần theo thứ tự mở vòng, hạn nộp, hạn chấm.",
        });
      }
      if (index > 0 && value.rounds[index - 1]!.deadlineAt > round.opensAt) {
        ctx.addIssue({
          code: "custom",
          path: ["rounds", index, "opensAt"],
          message: "Vòng sau không thể mở trước hạn nộp của vòng trước.",
        });
      }
    });
    if (value.registrationDeadline >= value.rounds[0]!.opensAt) {
      ctx.addIssue({
        code: "custom",
        path: ["registrationDeadline"],
        message: "Hạn đăng ký cần trước ngày mở vòng đầu tiên.",
      });
    }
    const scheduledStarts = value.dropSchedule
      .map(({ startsAt }) => Date.parse(startsAt))
      .sort((a, b) => a - b);
    if (
      scheduledStarts.some(
        (start, index) => index > 0 && start - scheduledStarts[index - 1]! <= 5 * 60_000,
      )
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["dropSchedule"],
        message: "Các phiên ghép đội cần cách nhau hơn 5 phút để không trùng đợt bổ sung.",
      });
    }
    if (value.dropSchedule.some(({ startsAt }) => !isVietnamTwentyHours(startsAt))) {
      ctx.addIssue({
        code: "custom",
        path: ["dropSchedule"],
        message: "Lịch phiên ghép đội chính thức phải bắt đầu lúc 20:00 giờ Việt Nam (UTC+7).",
      });
    }
    const priorities = value.rubric.map(({ priority }) => priority);
    if (new Set(priorities).size !== priorities.length) {
      ctx.addIssue({
        code: "custom",
        path: ["rubric"],
        message: "Thứ tự phá hòa cần khác nhau cho từng tiêu chí.",
      });
    }
  });

export type CompetitionDraft = z.infer<typeof competitionDraftSchema>;

const formDateTime = z
  .string()
  .min(1, "Chọn ngày và giờ.")
  .transform((value, ctx) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) {
      ctx.addIssue({ code: "custom", message: "Ngày giờ không hợp lệ." });
      return z.NEVER;
    }
    return date.toISOString();
  });

/** Biểu mẫu dùng datetime-local/string; transform thành body ISO-8601 đúng hợp đồng máy chủ. */
export const competitionDraftFormSchema = z
  .strictObject({
    unitId: z.uuid("Vui lòng chọn đơn vị tổ chức đã được duyệt."),
    template: competitionTemplateSchema,
    title: z
      .string()
      .trim()
      .min(3, "Tên cuộc thi cần ít nhất 3 ký tự.")
      .max(160, "Tên cuộc thi tối đa 160 ký tự."),
    slug: z
      .string()
      .trim()
      .min(3, "Đường dẫn ngắn cần ít nhất 3 ký tự.")
      .max(120, "Đường dẫn ngắn tối đa 120 ký tự.")
      .regex(SLUG_REGEX, "Đường dẫn ngắn chỉ gồm chữ thường a-z, số 0-9 và dấu gạch nối đơn."),
    field: z
      .string()
      .trim()
      .min(1, "Vui lòng nhập lĩnh vực cuộc thi.")
      .max(50, "Lĩnh vực tối đa 50 ký tự."),
    registrationDeadline: formDateTime,
    teamSizeMin: z.coerce
      .number()
      .int()
      .min(1, "Sĩ số tối thiểu từ 1.")
      .max(20, "Sĩ số tối đa là 20."),
    teamSizeMax: z.coerce
      .number()
      .int()
      .min(1, "Sĩ số tối đa từ 1.")
      .max(20, "Sĩ số tối đa là 20."),
    minUniversities: z.coerce
      .number()
      .int()
      .min(1, "Số trường tối thiểu từ 1.")
      .max(20, "Số trường tối đa là 20."),
    rounds: z
      .array(
        z.strictObject({
          name: z
            .string()
            .trim()
            .min(1, "Tên vòng thi không được để trống.")
            .max(120, "Tên vòng thi tối đa 120 ký tự."),
          opensAt: formDateTime,
          deadlineAt: formDateTime,
          judgingDeadlineAt: formDateTime,
        }),
      )
      .min(1, "Cuộc thi cần ít nhất 1 vòng thi.")
      .max(5, "Cuộc thi tối đa 5 vòng thi."),
    rubric: z
      .array(
        z.strictObject({
          name: z
            .string()
            .trim()
            .min(1, "Tên tiêu chí không được để trống.")
            .max(120, "Tên tiêu chí tối đa 120 ký tự."),
          description: z.string().trim().max(2000, "Mô tả tiêu chí tối đa 2000 ký tự."),
          priority: z.coerce.number().int().min(1).max(5),
        }),
      )
      .min(3, "Cần từ 3 đến 5 tiêu chí chấm.")
      .max(5, "Cần từ 3 đến 5 tiêu chí chấm."),
    dropPrompt: z
      .string()
      .trim()
      .min(20, "Đề bài tình huống cần ít nhất 20 ký tự.")
      .max(2000, "Đề bài tình huống tối đa 2000 ký tự."),
    dropQuestions: z
      .array(z.string().trim().min(1, "Câu hỏi gợi mở không được để trống.").max(300))
      .max(5),
    dropSchedule: z.array(z.strictObject({ startsAt: formDateTime })).max(20),
  })
  .pipe(competitionDraftSchema);
