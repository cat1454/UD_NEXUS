import "@ud-nexus/core/zod-locale";
import { competitionFields } from "./input-fields";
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
    case "prizeStructure":
    case "eligibilitySummary":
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
  return (
    date.getUTCHours() === 13 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  );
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

/** Biểu mẫu tạo và sửa cùng dùng một câu để BTC biết email này ai cũng thấy (T-440). */
export const CONTACT_EMAIL_HINT =
  "Không bắt buộc. Email này hiện công khai trên trang cuộc thi, không cấp quyền đăng nhập hay quyền Ban tổ chức.";

export const DEFAULT_PRIZE_STRUCTURE_TEMPLATE = [
  "Giải Nhất: 30.000.000đ + Cúp vô địch, Giấy chứng nhận",
  "Giải Nhì: 15.000.000đ + Cúp bạc & Giấy chứng nhận",
  "Giải Ba: 8.000.000đ + Cúp đồng & Giấy chứng nhận",
  "Giải Tiềm năng: 4.000.000đ + Kỷ niệm chương",
  "Giải Triển vọng: 3.000.000đ + Giấy khen",
].join("\n");

export function toCompetitionPatchBody(draft: CompetitionDraft): Omit<CompetitionDraft, "unitId"> {
  const { unitId: _unitId, ...patchBody } = draft;
  return patchBody;
}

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
  description: z.string().trim(),
  priority: z.number().int().min(1).max(5),
});

export const competitionDraftSchema = z
  .strictObject({
    unitId: z.uuid("Vui lòng chọn đơn vị tổ chức đã được duyệt."),
    template: competitionTemplateSchema,
    ...competitionFields,
    registrationDeadline: z.iso.datetime(),
    rounds: z.array(competitionRoundSchema).min(1, "Cuộc thi cần ít nhất 1 vòng thi.").max(32767),
    rubric: z
      .array(rubricCriterionSchema)
      .min(3, "Cần từ 3 đến 5 tiêu chí chấm.")
      .max(5, "Cần từ 3 đến 5 tiêu chí chấm."),
    dropSchedule: z.array(z.strictObject({ startsAt: z.iso.datetime() })),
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
    if (value.rounds[0] && value.registrationDeadline >= value.rounds[0].opensAt) {
      ctx.addIssue({
        code: "custom",
        path: ["registrationDeadline"],
        message: "Hạn đăng ký cần trước ngày mở vòng đầu tiên.",
        params: { involves: "rounds" },
      });
    }
    const scheduledStarts = value.dropSchedule.map(({ startsAt }) => Date.parse(startsAt));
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
    const firstDeadline = value.rounds[0]?.deadlineAt;
    if (
      firstDeadline !== undefined &&
      scheduledStarts.some((start) => start >= Date.parse(firstDeadline))
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["dropSchedule"],
        message: "Phiên ghép đội phải diễn ra trước hạn nộp bài của vòng 1.",
      });
    }
    const priorities = value.rubric.map(({ priority }) => priority);
    if (
      new Set(priorities).size !== priorities.length ||
      priorities.some((priority) => priority > priorities.length)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["rubric"],
        message: "Thứ tự khi bằng điểm không được trùng và phải liên tục từ 1.",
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

const optionalNullableText = (message: string) =>
  z
    .string()
    .trim()
    .max(4000, message)
    .nullable()
    .transform((value): string | null => (value ? value : null))
    .optional();

/** Biểu mẫu dùng datetime-local/string; transform thành body ISO-8601 đúng hợp đồng máy chủ. */
export const competitionDraftFormSchema = z
  .strictObject({
    ...competitionDraftSchema.shape,
    field: competitionFields.field.transform((value) => value || null),
    contactEmail: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? null : value),
      competitionFields.contactEmail,
    ),
    prizeStructure: optionalNullableText("Cơ cấu giải thưởng tối đa 4.000 ký tự."),
    eligibilitySummary: optionalNullableText("Yêu cầu cuộc thi tối đa 4.000 ký tự."),
    registrationDeadline: formDateTime,
    teamSizeMin: z.coerce.number(),
    teamSizeMax: z.coerce.number(),
    minUniversities: z.coerce.number(),
    rounds: z.array(
      competitionRoundSchema.extend({
        opensAt: formDateTime,
        deadlineAt: formDateTime,
        judgingDeadlineAt: formDateTime,
      }),
    ),
    rubric: z.array(rubricCriterionSchema.extend({ priority: z.coerce.number() })),
    dropSchedule: z.array(z.strictObject({ startsAt: formDateTime })),
  })
  .pipe(competitionDraftSchema);

export interface DraftIssue {
  /** Tên trường ở gốc biểu mẫu, dùng để tìm bước và ô cần sửa. */
  readonly key: string;
  readonly message: string;
  /** Trường ở bước sau cùng gây ra lỗi; chưa qua bước đó thì chưa chặn. */
  readonly involves?: string;
}

/** Lỗi của biểu mẫu, xếp theo thứ tự bước; rỗng khi bản nháp lưu được. */
export function draftIssues(values: unknown): readonly DraftIssue[] {
  const parsed = competitionDraftFormSchema.safeParse(values);
  if (parsed.success) return [];
  return parsed.error.issues
    .map((issue) => {
      const involves: unknown = issue.code === "custom" ? issue.params?.involves : undefined;
      return {
        key: String(issue.path[0] ?? "form"),
        message: issue.message,
        ...(typeof involves === "string" ? { involves } : {}),
      };
    })
    .sort((a, b) => stepIndexForField(a.key) - stepIndexForField(b.key));
}

/** Lỗi ở các bước đứng trước `target`, để chặn mở bước sau khi bước trước còn thiếu. */
export function draftIssuesBeforeStep(values: unknown, target: number): readonly DraftIssue[] {
  return draftIssues(values).filter(
    ({ key, involves }) =>
      Math.max(stepIndexForField(key), involves ? stepIndexForField(involves) : 0) < target,
  );
}
