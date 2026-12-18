import { z } from "zod";

const templateSchema = z.enum([
  "HACKATHON_48H",
  "STARTUP_3_ROUNDS",
  "DIGITAL_TRANSFORMATION",
]);

const competitionRoundSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  opensAt: z.iso.datetime(),
  deadlineAt: z.iso.datetime(),
  judgingDeadlineAt: z.iso.datetime(),
});

const rubricCriterionSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000),
  priority: z.number().int().min(1).max(5),
});

export const competitionDraftSchema = z
  .strictObject({
    unitId: z.uuid(),
    template: templateSchema,
    title: z.string().trim().min(3).max(160),
    slug: z.string().trim().min(3).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    field: z.string().trim().min(1).max(50),
    registrationDeadline: z.iso.datetime(),
    teamSizeMin: z.number().int().min(1).max(20),
    teamSizeMax: z.number().int().min(1).max(20),
    minUniversities: z.number().int().min(1).max(20),
    rounds: z.array(competitionRoundSchema).min(1).max(5),
    rubric: z.array(rubricCriterionSchema).min(3).max(5),
    dropPrompt: z.string().trim().min(20).max(2000),
    dropQuestions: z.array(z.string().trim().min(1).max(300)).max(5),
    dropSchedule: z.array(z.strictObject({ startsAt: z.iso.datetime() })).max(20),
  })
  .superRefine((value, ctx) => {
    if (value.teamSizeMin > value.teamSizeMax) {
      ctx.addIssue({ code: "custom", path: ["teamSizeMax"], message: "Sĩ số tối đa phải lớn hơn hoặc bằng tối thiểu." });
    }
    if (value.minUniversities > value.teamSizeMax) {
      ctx.addIssue({ code: "custom", path: ["minUniversities"], message: "Số trường tối thiểu không thể vượt sĩ số tối đa." });
    }
    value.rounds.forEach((round, index) => {
      if (!(round.opensAt < round.deadlineAt && round.deadlineAt <= round.judgingDeadlineAt)) {
        ctx.addIssue({ code: "custom", path: ["rounds", index], message: "Lịch vòng cần theo thứ tự mở vòng, hạn nộp, hạn chấm." });
      }
      if (index > 0 && value.rounds[index - 1]!.deadlineAt > round.opensAt) {
        ctx.addIssue({ code: "custom", path: ["rounds", index, "opensAt"], message: "Vòng sau không thể mở trước hạn nộp của vòng trước." });
      }
    });
    if (value.registrationDeadline >= value.rounds[0]!.opensAt) {
      ctx.addIssue({ code: "custom", path: ["registrationDeadline"], message: "Hạn đăng ký cần trước ngày mở vòng đầu tiên." });
    }
    const scheduledStarts = value.dropSchedule.map(({ startsAt }) => Date.parse(startsAt)).sort((a, b) => a - b);
    if (scheduledStarts.some((start, index) => index > 0 && start - scheduledStarts[index - 1]! <= 5 * 60_000)) {
      ctx.addIssue({ code: "custom", path: ["dropSchedule"], message: "Các phiên ghép đội cần cách nhau hơn 5 phút để không trùng đợt bổ sung." });
    }
    const priorities = value.rubric.map(({ priority }) => priority);
    if (new Set(priorities).size !== priorities.length) {
      ctx.addIssue({ code: "custom", path: ["rubric"], message: "Thứ tự phá hòa cần khác nhau cho từng tiêu chí." });
    }
  });

export type CompetitionDraft = z.infer<typeof competitionDraftSchema>;

const formDateTime = z.string().min(1, "Chọn ngày và giờ.").transform((value, ctx) => {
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
    unitId: z.uuid(),
    template: templateSchema,
    title: z.string().trim().min(3).max(160),
    slug: z.string().trim().min(3).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    field: z.string().trim().min(1).max(80),
    registrationDeadline: formDateTime,
    teamSizeMin: z.coerce.number().int().min(1).max(20),
    teamSizeMax: z.coerce.number().int().min(1).max(20),
    minUniversities: z.coerce.number().int().min(1).max(20),
    rounds: z.array(z.strictObject({ name: z.string().trim().min(1).max(120), opensAt: formDateTime, deadlineAt: formDateTime, judgingDeadlineAt: formDateTime })).min(1).max(5),
    rubric: z.array(z.strictObject({ name: z.string().trim().min(1).max(120), description: z.string().trim().max(2000), priority: z.coerce.number().int().min(1).max(5) })).min(3).max(5),
    dropPrompt: z.string().trim().min(20).max(2000),
    dropQuestions: z.array(z.string().trim().min(1).max(300)).max(5),
    dropSchedule: z.array(z.strictObject({ startsAt: formDateTime })).max(20),
  })
  .superRefine((value, ctx) => {
    if (value.teamSizeMin > value.teamSizeMax) ctx.addIssue({ code: "custom", path: ["teamSizeMax"], message: "Sĩ số tối đa phải lớn hơn hoặc bằng tối thiểu." });
    if (value.minUniversities > value.teamSizeMax) ctx.addIssue({ code: "custom", path: ["minUniversities"], message: "Số trường tối thiểu không thể vượt sĩ số tối đa." });
    value.rounds.forEach((round, index) => {
      if (!(round.opensAt < round.deadlineAt && round.deadlineAt <= round.judgingDeadlineAt)) ctx.addIssue({ code: "custom", path: ["rounds", index], message: "Lịch vòng cần theo thứ tự mở vòng, hạn nộp, hạn chấm." });
      if (index > 0 && value.rounds[index - 1]!.deadlineAt > round.opensAt) ctx.addIssue({ code: "custom", path: ["rounds", index, "opensAt"], message: "Vòng sau không thể mở trước hạn nộp của vòng trước." });
    });
    const priorities = value.rubric.map(({ priority }) => priority);
    if (new Set(priorities).size !== priorities.length) ctx.addIssue({ code: "custom", path: ["rubric"], message: "Thứ tự phá hòa cần khác nhau cho từng tiêu chí." });
  })
  .pipe(competitionDraftSchema);
