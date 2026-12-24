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

export const createOrganizerUnitSchema = organizerUnitFieldsSchema;
export const updateOrganizerUnitSchema = organizerUnitFieldsSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Cần cung cấp ít nhất một trường hồ sơ.");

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

export function assertOrganizerResubmission(status: string, evidenceUrl: string | null): void {
  if (status !== "NEEDS_INFO") {
    throw new ApiError("CONFLICT", {
      message: "Chỉ bổ sung hồ sơ được khi đơn vị đang được yêu cầu bổ sung thông tin.",
      hint: "Tải lại trạng thái và xem yêu cầu bổ sung của quản trị viên.",
    });
  }
  if (!organizerEvidenceUrlSchema.safeParse(evidenceUrl).success) {
    throw new ApiError("VALIDATION_ERROR", {
      hint: "Bổ sung URL minh chứng HTTP hoặc HTTPS hợp lệ trước khi gửi lại.",
      details: {
        fields: [{ location: "body", field: "evidenceUrl", message: "Cần URL minh chứng hợp lệ." }],
      },
    });
  }
}
