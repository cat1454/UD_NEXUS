import { z } from "zod";

/** VARCHAR(254): độ dài tối đa của một địa chỉ email. */
export const CONTACT_EMAIL_MAX_LENGTH = 254;

export const competitionFields = {
  title: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập tên cuộc thi.")
    .max(255, "Tên cuộc thi tối đa 255 ký tự."),
  slug: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập đường dẫn ngắn.")
    .max(120, "Đường dẫn ngắn tối đa 120 ký tự.")
    .regex(
      /^[A-Za-z0-9_-]+$/,
      "Đường dẫn ngắn chỉ gồm chữ cái không dấu, số, dấu gạch ngang và gạch dưới.",
    )
    .transform((value) => value.toLowerCase()),
  field: z.string().trim().max(50, "Lĩnh vực tối đa 50 ký tự.").nullable(),
  teamSizeMin: z.number().int().min(1, "Sĩ số tối thiểu từ 1.").max(32767),
  teamSizeMax: z.number().int().min(1, "Sĩ số tối đa từ 1.").max(32767),
  minUniversities: z.number().int().min(1, "Số trường tối thiểu từ 1.").max(32767),
  dropPrompt: z.string().trim().min(1, "Vui lòng nhập đề bài tình huống."),
  dropQuestions: z.array(z.string().trim().min(1, "Câu hỏi gợi mở không được để trống.")),
  contactEmail: z
    .string()
    .trim()
    .max(CONTACT_EMAIL_MAX_LENGTH, `Email liên hệ tối đa ${CONTACT_EMAIL_MAX_LENGTH} ký tự.`)
    .pipe(z.email("Email liên hệ chưa đúng định dạng, ví dụ btc@udn.vn."))
    .nullable()
    .optional(),
  prizeStructure: z
    .string()
    .trim()
    .max(4000, "Cơ cấu giải thưởng tối đa 4.000 ký tự.")
    .nullable()
    .optional(),
  eligibilitySummary: z
    .string()
    .trim()
    .max(4000, "Yêu cầu cuộc thi tối đa 4.000 ký tự.")
    .nullable()
    .optional(),
};
