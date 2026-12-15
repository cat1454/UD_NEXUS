import { pageQuerySchema, paginatedSchema } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const COMPETITION_PORTAL_TAGS = ["Cổng thông tin cuộc thi"] as const;

export const PUBLIC_COMPETITION_STATUSES = [
  "PUBLISHED",
  "JUDGING",
  "RESULTS_STAGED",
  "RESULTS_PUBLISHED",
  "ARCHIVED",
] as const;

export type PublicCompetitionStatus = (typeof PUBLIC_COMPETITION_STATUSES)[number];

export const COMPETITION_TEMPLATES = [
  "HACKATHON_48H",
  "STARTUP_3_ROUNDS",
  "DIGITAL_TRANSFORMATION",
] as const;

export type CompetitionTemplate = (typeof COMPETITION_TEMPLATES)[number];

export const ORGANIZER_UNIT_TYPES = ["CLUB", "YOUTH_UNION", "FACULTY", "UNIVERSITY"] as const;

export type OrganizerUnitType = (typeof ORGANIZER_UNIT_TYPES)[number];

export const COMPETITION_SORT_FIELDS = [
  "registrationDeadline",
  "createdAt",
  "updatedAt",
  "title",
  "status",
] as const;

export type CompetitionSortField = (typeof COMPETITION_SORT_FIELDS)[number];

export interface CompetitionSortClause {
  readonly field: CompetitionSortField;
  readonly direction: "asc" | "desc";
}

const SORT_FIELD_SET = new Set<string>(COMPETITION_SORT_FIELDS);

/**
 * Phân tích tham số `sort=<field>,<asc|desc>;...` cho API-16.
 * Trả `null` nếu có phần tử rỗng, sai cú pháp, trùng trường hoặc trường không được phép sắp xếp.
 */
export function parseCompetitionSort(raw: string): CompetitionSortClause[] | null {
  const parts = raw.split(";");
  if (parts.length === 0) return null;

  const seen = new Set<CompetitionSortField>();
  const clauses: CompetitionSortClause[] = [];

  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed === "") return null;
    const segments = trimmed.split(",");
    if (segments.length !== 2) return null;

    const field = segments[0]?.trim() ?? "";
    const direction = segments[1]?.trim() ?? "";
    if (!SORT_FIELD_SET.has(field)) return null;
    if (direction !== "asc" && direction !== "desc") return null;

    const typedField = field as CompetitionSortField;
    if (seen.has(typedField)) return null;
    seen.add(typedField);
    clauses.push({ field: typedField, direction });
  }

  return clauses;
}

export const competitionOrganizerUnitSchema = z.object({
  id: z.uuid(),
  name: z.string().meta({ example: "CLB IT DUT" }),
  unitType: z.enum(ORGANIZER_UNIT_TYPES),
  university: z.object({
    id: z.uuid(),
    code: z.string().meta({ example: "DUT" }),
    name: z.string().meta({ example: "Trường Đại học Bách khoa - ĐHĐN" }),
  }),
});

export const competitionCardSchema = z
  .object({
    id: z.uuid(),
    slug: z.string().meta({ example: "ud-hackathon-2026" }),
    title: z.string().meta({ example: "UD Hackathon 2026" }),
    template: z.enum(COMPETITION_TEMPLATES),
    status: z.enum(PUBLIC_COMPETITION_STATUSES),
    field: z.string().nullable().meta({ example: "AI & Data" }),
    registrationDeadline: z.string().meta({ format: "date-time" }),
    interSchoolRequirement: z.object({
      minTeamSize: z.number().int().min(1),
      maxTeamSize: z.number().int().min(1),
      minUniversities: z.number().int().min(1),
    }),
    nextDropSessionAt: z.string().nullable().meta({ format: "date-time" }),
    organizerUnit: competitionOrganizerUnitSchema,
  })
  .meta({ id: "CompetitionCard" });

export const listCompetitionsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/competitions",
  operationId: "API-16",
  summary: "Tra cứu Cổng thông tin cuộc thi công khai",
  description: [
    "Tra cứu danh sách cuộc thi công khai (chỉ từ trạng thái `PUBLISHED` trở đi, tuyệt đối không lộ `DRAFT`) (G01).",
    "Hỗ trợ lọc theo `organizerUnitId`, `status`, `field`, `keyword`, phân trang (`page`, `size`) và sắp xếp đa trường `sort=<field>,<asc|desc>` cách nhau bởi `;`.",
  ].join("\n\n"),
  tags: COMPETITION_PORTAL_TAGS,
  query: pageQuerySchema.extend({
    organizerUnitId: z.uuid().optional().meta({
      description: "Lọc theo đơn vị tổ chức (UUIDv7).",
    }),
    status: z.enum(PUBLIC_COMPETITION_STATUSES).optional().meta({
      description:
        "Lọc theo trạng thái công khai (`PUBLISHED`, `JUDGING`, `RESULTS_STAGED`, `RESULTS_PUBLISHED`, `ARCHIVED`). Không chấp nhận `DRAFT`.",
      example: "PUBLISHED",
    }),
    field: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .refine((value) => !value.includes("\u0000"), {
        message: "Không được chứa ký tự NUL.",
      })
      .optional()
      .meta({
        description: "Lọc theo lĩnh vực cuộc thi (khớp chính xác không phân biệt hoa thường).",
        example: "AI & Data",
      }),
    keyword: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine((value) => !value.includes("\u0000"), {
        message: "Không được chứa ký tự NUL.",
      })
      .optional()
      .meta({
        description: "Tìm kiếm theo tên cuộc thi, slug hoặc tên đơn vị tổ chức.",
        example: "Hackathon",
      }),
    sort: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine((value) => parseCompetitionSort(value) !== null, {
        message:
          "Tham số sort phải có dạng `<field>,<asc|desc>` (nhiều trường cách nhau bởi `;`), với field thuộc registrationDeadline, createdAt, updatedAt, title, status.",
      })
      .optional()
      .meta({
        description:
          "Sắp xếp `<field>,<asc|desc>` (nhiều trường cách nhau `;`). Trường hợp lệ: `registrationDeadline`, `createdAt`, `updatedAt`, `title`, `status`.",
        example: "registrationDeadline,asc;title,asc",
      }),
  }),
  response: {
    status: 200,
    description: "Danh sách thẻ cuộc thi công khai có phân trang",
    schema: paginatedSchema(competitionCardSchema),
  },
  errors: ["ACCOUNT_SUSPENDED"],
});
