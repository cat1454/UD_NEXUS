import {
  ORGANIZER_UNIT_TYPES,
  createOrganizerUnitSchema,
  updateOrganizerUnitSchema,
  pageQuerySchema,
  paginatedSchema,
} from "@ud-nexus/core";
import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";

export const organizerUnitItemSchema = z
  .object({
    id: z.uuid(),
    universityId: z.uuid().nullable(),
    parentUnitId: z.uuid().nullable(),
    parentUnit: z.object({ id: z.uuid(), name: z.string() }).nullable(),
    submittedAt: z.iso.datetime(),
    name: z.string(),
    unitType: z.enum(ORGANIZER_UNIT_TYPES),
    contactName: z.string(),
    contactEmail: z.string(),
    evidenceUrl: z.string().nullable(),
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
export const createOrganizerUnitEndpoint = defineEndpoint({
  ...common,
  method: "post",
  path: "/api/v1/organizer/units",
  operationId: "API-77",
  summary: "Đăng ký đơn vị tổ chức",
  description:
    "Yêu cầu session cookie, CORE_PROCESSING và X-CSRF-Token. URL minh chứng HTTP/HTTPS bắt buộc. `universityId` là null với đơn vị cấp ĐHĐN (chỉ Đoàn, Hội Sinh viên). `parentUnitId` là đơn vị quản lý trực tiếp đã duyệt: CLB chọn Đoàn hoặc Hội của trường mình, Đoàn và Hội chọn cấp trên cùng nhánh. Tạo hồ sơ PENDING và người đăng ký là LEAD trong cùng giao dịch.",
  body: createOrganizerUnitSchema,
  response: { status: 201, description: "Đã gửi hồ sơ", schema: organizerUnitItemSchema },
  errors: [...common.errors, "CSRF_INVALID", "NOT_FOUND", "CONFLICT"],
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
    "Yêu cầu session cookie, CORE_PROCESSING và X-CSRF-Token. LEAD/COLLABORATOR active bổ sung khi NEEDS_INFO, chuyển PENDING. Giữ metadata duyệt gần nhất. Bỏ qua evidenceUrl giữ nguyên, cấm null, hồ sơ thiếu phải bổ sung minh chứng.",
  params: z.object({ unitId: z.uuid().transform((value) => value.toLowerCase()) }),
  body: updateOrganizerUnitSchema,
  response: { status: 200, description: "Đã gửi lại hồ sơ", schema: organizerUnitItemSchema },
  errors: [...common.errors, "CSRF_INVALID", "NOT_FOUND", "CONFLICT"],
});

export const listParentUnitCandidatesEndpoint = defineEndpoint({
  ...common,
  method: "get",
  path: "/api/v1/organizer/parent-units",
  operationId: "API-197",
  summary: "Đơn vị quản lý chọn được",
  description:
    "Yêu cầu session cookie và CORE_PROCESSING. Trả các Đoàn, Hội Sinh viên đã duyệt làm được cấp trên trực tiếp cho loại đơn vị và trường đã chọn (ADR-44). Bỏ trống `universityId` khi tìm cấp trên cho đơn vị cấp ĐHĐN.",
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
