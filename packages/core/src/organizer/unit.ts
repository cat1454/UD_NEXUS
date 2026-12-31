import { z } from "zod";
import { ApiError } from "../api/errors";
import { PARENT_UNIT_REQUIRED, SELF_REGISTERED_UNIT_TYPES } from "./unit-tree";

const lowerUuid = z.uuid().transform((value) => value.toLowerCase());

export const organizerEvidenceUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((value) => {
    try {
      const protocol = new URL(value).protocol;
      return protocol === "http:" || protocol === "https:";
    } catch {
      return false;
    }
  }, "URL minh chứng phải sử dụng HTTP hoặc HTTPS.");

export const organizerUnitFieldsSchema = z.strictObject({
  name: z.string().trim().min(1).max(255),
  unitType: z.enum(SELF_REGISTERED_UNIT_TYPES),
  /** `null`: đơn vị thuộc cơ quan ĐHĐN; chỉ dùng cho Đoàn và Hội Sinh viên (ADR-44). */
  universityId: lowerUuid.nullable(),
  /** Đơn vị quản lý trực tiếp, cũng là bên duyệt hồ sơ (ADR-55). */
  parentUnitId: z.uuid({ error: PARENT_UNIT_REQUIRED }).transform((value) => value.toLowerCase()),
  contactName: z.string().trim().min(1).max(120),
  contactEmail: z.string().trim().toLowerCase().email().max(255),
  evidenceUrl: organizerEvidenceUrlSchema,
});

/** Tệp minh chứng khi đăng ký đơn vị: PDF hoặc ảnh PNG, JPEG, WebP. */
export const UNIT_EVIDENCE_MAX_BYTES = 10 * 1024 * 1024;

const EVIDENCE_REQUIRED = "Tải tệp minh chứng lên hoặc dán đường dẫn.";
const EVIDENCE_SINGLE = "Chỉ gửi tệp hoặc đường dẫn minh chứng, không gửi cả hai.";

/** Minh chứng gửi bằng đường dẫn hoặc bằng tệp; tệp mới thay cho đường dẫn cũ và ngược lại. */
const organizerUnitInputSchema = organizerUnitFieldsSchema.extend({
  evidenceUrl: organizerEvidenceUrlSchema.optional(),
  evidenceFile: z
    .file()
    .max(UNIT_EVIDENCE_MAX_BYTES, "Tệp minh chứng tối đa 10 MB.")
    .meta({ format: "binary" })
    .optional(),
});

interface EvidenceInput {
  readonly evidenceUrl?: string | undefined;
  readonly evidenceFile?: File | undefined;
}
const hasSingleEvidence = ({ evidenceUrl, evidenceFile }: EvidenceInput) =>
  evidenceUrl === undefined || evidenceFile === undefined;

export const createOrganizerUnitSchema = organizerUnitInputSchema
  .refine(
    ({ evidenceUrl, evidenceFile }) => evidenceUrl !== undefined || evidenceFile !== undefined,
    { path: ["evidenceUrl"], message: EVIDENCE_REQUIRED },
  )
  .refine(hasSingleEvidence, { path: ["evidenceFile"], message: EVIDENCE_SINGLE });
export const updateOrganizerUnitSchema = organizerUnitInputSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Cần cung cấp ít nhất một trường hồ sơ.")
  .refine(hasSingleEvidence, { path: ["evidenceFile"], message: EVIDENCE_SINGLE });

/** Lý do tạm dừng được gửi nguyên văn trong thông báo cho thành viên đơn vị. */
export const UNIT_SUSPENSION_REASON_MAX_LENGTH = 500;

/** Đơn vị bị Quản trị ĐHĐN tạm dừng: không tạo, phát hành cuộc thi, mời thành viên hay duyệt cấp dưới. */
export function assertUnitNotSuspended(suspendedAt: Date | null): void {
  if (suspendedAt !== null)
    throw new ApiError("FORBIDDEN", {
      message: "Đơn vị đang bị tạm dừng.",
      hint: "Liên hệ Quản trị viên Đại học Đà Nẵng để được mở lại.",
    });
}

export function assertOrganizerResubmission(
  status: string,
  evidenceUrl: string | null,
  hasEvidenceFile = false,
): void {
  if (status !== "NEEDS_INFO") {
    throw new ApiError("CONFLICT", {
      message: "Chỉ bổ sung hồ sơ được khi đơn vị đang được yêu cầu bổ sung thông tin.",
      hint: "Tải lại trạng thái và xem yêu cầu bổ sung của quản trị viên.",
    });
  }
  if (!hasEvidenceFile && !organizerEvidenceUrlSchema.safeParse(evidenceUrl).success) {
    throw new ApiError("VALIDATION_ERROR", {
      hint: "Tải tệp minh chứng hoặc dán đường dẫn HTTP, HTTPS hợp lệ trước khi gửi lại.",
      details: {
        fields: [{ location: "body", field: "evidenceUrl", message: EVIDENCE_REQUIRED }],
      },
    });
  }
}
