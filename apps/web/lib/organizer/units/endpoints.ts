import {
  ORGANIZER_UNIT_TYPES,
  createOrganizerUnitSchema,
  updateOrganizerUnitSchema,
  pageQuerySchema,
  paginatedSchema,
} from "@ud-nexus/core";
import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { unitEvidenceFileSchema } from "@/lib/organizer-units/files";

import { readUnitProfileBody } from "./profile-body";

export const organizerUnitItemSchema = z
  .object({
    id: z.uuid(),
    universityId: z.uuid().nullable(),
    parentUnitId: z.uuid().nullable(),
    parentUnit: z.object({ id: z.uuid(), name: z.string() }).nullable(),
    submittedAt: z.iso.datetime(),
    autoApproveAt: z.iso.datetime().nullable().meta({
      description:
        "Sau mốc này hệ thống tự duyệt (ADR-55). `null` khi hồ sơ không chờ, chưa có cấp trên hoặc cấp trên đang tạm dừng.",
    }),
    name: z.string(),
    unitType: z.enum(ORGANIZER_UNIT_TYPES),
    contactName: z.string(),
    contactEmail: z.string(),
    evidenceUrl: z.string().nullable(),
    evidenceFile: unitEvidenceFileSchema.nullable().meta({
      description: "Tệp minh chứng đã tải lên, mở bằng API-225. Có tệp thì `evidenceUrl` là null.",
    }),
    logoUrl: z.string().nullable(),
    status: z.enum(["PENDING", "NEEDS_INFO", "APPROVED", "REJECTED"]),
    reviewNote: z.string().nullable(),
    reviewedAt: z.iso.datetime().nullable(),
    suspendedAt: z.iso.datetime().nullable().meta({ description: "`null`: đang hoạt động." }),
    suspendedReason: z.string().nullable(),
    createdAt: z.iso.datetime(),
    role: z.enum(["LEAD", "COLLABORATOR"]),
  })
  .meta({ id: "OrganizerUnitItem" });

const common = {
  tags: ["Đơn vị tổ chức"],
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "CONSENT_REQUIRED"] as const,
};
const WRITE_ERRORS = [
  "CSRF_INVALID",
  "NOT_FOUND",
  "CONFLICT",
  "INVALID_FILE_TYPE",
  "FILE_TOO_LARGE",
  "PAYLOAD_TOO_LARGE",
  "RATE_LIMITED",
] as const;
const profileContent = (json: z.ZodType) => ({
  "application/json": { schema: json },
  "multipart/form-data": {
    schema: z.object({
      profile: z
        .string()
        .meta({ description: "Các trường hồ sơ dạng JSON, không có evidenceUrl." }),
      evidence: z.string().meta({ format: "binary" }),
    }),
  },
});

export const createOrganizerUnitEndpoint = defineEndpoint({
  ...common,
  method: "post",
  path: "/api/v1/organizer/units",
  operationId: "API-77",
  summary: "Đăng ký đơn vị tổ chức",
  description:
    "Yêu cầu session cookie, CORE_PROCESSING và X-CSRF-Token. Bắt buộc có minh chứng: gửi JSON với `evidenceUrl` HTTP/HTTPS, hoặc multipart/form-data với `profile` (JSON) và `evidence` (PDF, PNG, JPEG, WebP tối đa 10 MiB). Tối đa 10 lượt/phút/tài khoản, chung với API-78 và API-222. `universityId` là null với đơn vị thuộc cơ quan ĐHĐN (chỉ Đoàn, Hội Sinh viên). `parentUnitId` bắt buộc, là đơn vị quản lý trực tiếp đã duyệt và đang hoạt động: Liên chi Đoàn chọn Đoàn trường; Liên chi Hội, CLB chọn Hội Sinh viên trường; Đoàn và Hội chọn cấp trên cùng nhánh. Đơn vị cấp ĐHĐN đứng đầu nhánh, Ban/Đơn vị tương đương do Quản trị cấp (API-205). Hồ sơ chờ quá 15 ngày được tự duyệt (ADR-55). Tạo hồ sơ PENDING và người đăng ký là LEAD trong cùng giao dịch.",
  body: createOrganizerUnitSchema,
  readBody: readUnitProfileBody,
  requestContent: profileContent(createOrganizerUnitSchema),
  response: { status: 201, description: "Đã gửi hồ sơ", schema: organizerUnitItemSchema },
  errors: [...common.errors, ...WRITE_ERRORS],
});
export const listOrganizerUnitsEndpoint = defineEndpoint({
  ...common,
  method: "get",
  path: "/api/v1/organizer/units",
  operationId: "API-78-GET",
  summary: "Danh sách đơn vị của tôi",
  description:
    "Yêu cầu session cookie và CORE_PROCESSING. Chỉ membership còn hiệu lực. Sắp xếp createdAt DESC, id DESC. Metadata thẩm định thuộc lần duyệt gần nhất.",
  query: pageQuerySchema,
  response: {
    status: 200,
    description: "Danh sách phân trang",
    schema: paginatedSchema(organizerUnitItemSchema),
  },
});
export const updateOrganizerUnitEndpoint = defineEndpoint({
  ...common,
  method: "patch",
  path: "/api/v1/organizer/units/{unitId}",
  operationId: "API-78-PATCH",
  summary: "Bổ sung hồ sơ đơn vị",
  description:
    "Yêu cầu session cookie, CORE_PROCESSING và X-CSRF-Token. LEAD/COLLABORATOR active bổ sung khi NEEDS_INFO, chuyển PENDING. Giữ metadata duyệt gần nhất. Bỏ qua minh chứng thì giữ nguyên; gửi tệp (multipart như API-77) hoặc evidenceUrl thì thay minh chứng cũ, cấm null, hồ sơ thiếu phải bổ sung minh chứng hoặc đơn vị quản lý. Gửi lại thì tính lại 15 ngày tự duyệt; giữ nguyên đơn vị quản lý cũ thì không kiểm lại nhánh.",
  params: z.object({ unitId: z.uuid().transform((value) => value.toLowerCase()) }),
  body: updateOrganizerUnitSchema,
  readBody: readUnitProfileBody,
  requestContent: profileContent(updateOrganizerUnitSchema),
  response: { status: 200, description: "Đã gửi lại hồ sơ", schema: organizerUnitItemSchema },
  errors: [...common.errors, ...WRITE_ERRORS],
});

export const listParentUnitCandidatesEndpoint = defineEndpoint({
  ...common,
  method: "get",
  path: "/api/v1/organizer/parent-units",
  operationId: "API-197",
  summary: "Đơn vị quản lý chọn được",
  description:
    "Yêu cầu session cookie và CORE_PROCESSING. Trả các Đoàn, Hội Sinh viên đã duyệt và không bị tạm dừng, làm được cấp trên trực tiếp cho loại đơn vị và trường đã chọn (ADR-44, ADR-55). Bỏ trống `universityId` khi tìm cấp trên cho đơn vị cấp ĐHĐN.",
  query: z.object({
    unitType: z.enum(ORGANIZER_UNIT_TYPES),
    universityId: z.uuid().optional(),
  }),
  response: {
    status: 200,
    description: "Danh sách đơn vị quản lý, không kèm thông tin liên hệ",
    schema: z.object({
      data: z.array(
        z.object({
          id: z.uuid(),
          name: z.string(),
          unitType: z.enum(ORGANIZER_UNIT_TYPES),
          universityId: z.uuid().nullable(),
        }),
      ),
    }),
  },
});
