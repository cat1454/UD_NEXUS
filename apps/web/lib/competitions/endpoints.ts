import {
  COMPETITION_PHASES,
  COMPETITION_RESULT_MEDALS,
  ORGANIZER_UNIT_TYPES,
  pageQuerySchema,
  paginatedSchema,
  type OrganizerUnitType,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

import { APPEARANCE_ASSETS, competitionAppearanceSchema } from "./appearance";

const COMPETITION_PORTAL_TAGS = ["Cổng thông tin cuộc thi"] as const;

export const PUBLIC_COMPETITION_STATUSES = [
  "PUBLISHED",
  "JUDGING",
  "RESULTS_STAGED",
  "RESULTS_PUBLISHED",
  "ARCHIVED",
] as const;

export type PublicCompetitionStatus = (typeof PUBLIC_COMPETITION_STATUSES)[number];

export const COMPETITION_STATUSES = ["DRAFT", ...PUBLIC_COMPETITION_STATUSES] as const;

export type CompetitionStatus = (typeof COMPETITION_STATUSES)[number];

export const ROUND_STATUSES = ["UPCOMING", "OPEN", "CLOSED", "JUDGING", "DONE"] as const;

export type RoundStatus = (typeof ROUND_STATUSES)[number];

export const DROP_SESSION_STATUSES = [
  "SCHEDULED",
  "COLLECTING",
  "MATCHING",
  "DISCUSSING",
  "CHOOSING",
  "CLOSED",
  "POSTPONED",
] as const;

export type DropSessionStatus = (typeof DROP_SESSION_STATUSES)[number];

export const COMPETITION_TEMPLATES = [
  "HACKATHON_48H",
  "STARTUP_3_ROUNDS",
  "DIGITAL_TRANSFORMATION",
] as const;

export type CompetitionTemplate = (typeof COMPETITION_TEMPLATES)[number];

export { ORGANIZER_UNIT_TYPES, type OrganizerUnitType };

export const COMPETITION_GROUP_BY = ["UNIT", "FIELD", "YEAR"] as const;

export type CompetitionGroupBy = (typeof COMPETITION_GROUP_BY)[number];

/** Khóa của nhóm gồm cuộc thi chưa có lĩnh vực hoặc chưa có vòng 1. */
export const NO_GROUP_KEY = "__none__";

const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const isYear = (value: string) =>
  /^\d{4}$/.test(value) && Number(value) >= MIN_YEAR && Number(value) <= MAX_YEAR;

/** Khóa nhóm phải đúng dạng của cách nhóm, nếu không truy vấn sẽ lỗi hoặc luôn rỗng. */
function isGroupKeyValid(groupBy: CompetitionGroupBy | undefined, key: string): boolean {
  switch (groupBy) {
    case undefined:
      return false;
    case "UNIT":
      return z.uuid().safeParse(key).success;
    case "FIELD":
      return true;
    case "YEAR":
      return key === NO_GROUP_KEY || isYear(key);
  }
}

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
    id: z.uuid().nullable().meta({ description: "null với đơn vị cấp Đại học Đà Nẵng." }),
    code: z.string().meta({ example: "DUT" }),
    name: z.string().meta({ example: "Trường Đại học Bách khoa - Đại học Đà Nẵng" }),
  }),
  logoUrl: z.string().nullable().meta({ description: "null khi đơn vị chưa có logo riêng." }),
});

const competitionArchiveSchema = z.object({
  teams: z.number().int().min(0),
  students: z.number().int().min(0),
  universities: z.number().int().min(0),
  awards: z.array(
    z.object({
      awardTitle: z.string(),
      medal: z.enum(COMPETITION_RESULT_MEDALS).nullable(),
      teamName: z.string(),
    }),
  ),
});

export type CompetitionArchive = z.infer<typeof competitionArchiveSchema>;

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
    bannerUrl: z.string().nullable().meta({
      description: "Đường dẫn ảnh bìa cùng gốc; `null` khi Ban tổ chức chưa tải ảnh.",
    }),
    appearance: competitionAppearanceSchema,
    organizerUnit: competitionOrganizerUnitSchema,
    archive: competitionArchiveSchema.nullable().meta({
      description: "Số liệu và giải đã công bố; `null` khi cuộc thi chưa công bố kết quả.",
    }),
    councilRequired: z.boolean().optional().meta({
      description: "true khi Hội đồng xét chọn theo vòng (J06); bỏ trống khi không áp dụng.",
    }),
  })
  .meta({ id: "CompetitionCard" });

const competitionGroupSchema = z.object({
  key: z
    .string()
    .meta({ description: `Giá trị truyền vào \`group\`; \`${NO_GROUP_KEY}\` là nhóm trống.` }),
  label: z.string().meta({ example: "Năm 2026" }),
  count: z.number().int().min(1),
});

export type CompetitionGroup = z.infer<typeof competitionGroupSchema>;

const competitionPageSchema = paginatedSchema(competitionCardSchema).extend({
  groups: z.array(competitionGroupSchema).nullable().meta({
    description: "Số cuộc thi của từng nhóm; `null` khi không truyền `groupBy`.",
  }),
});

export type CompetitionPage = z.infer<typeof competitionPageSchema>;

export const listCompetitionsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/competitions",
  operationId: "API-16",
  summary: "Tra cứu Cổng thông tin cuộc thi công khai",
  description: [
    "Tra cứu danh sách cuộc thi công khai (chỉ từ trạng thái `PUBLISHED` trở đi, tuyệt đối không lộ `DRAFT`) (G01).",
    "Hỗ trợ lọc theo `organizerUnitId`, `status`, `field`, `keyword`, phân trang (`page`, `size`) và sắp xếp đa trường `sort=<field>,<asc|desc>` cách nhau bởi `;`.",
    "`phase` tách cuộc thi đang diễn ra và đã tổ chức; `year` tính theo ngày mở vòng 1, giờ GMT+7. `groupBy` trả thêm `groups` với số cuộc thi của từng nhóm trên toàn bộ kết quả lọc, không phụ thuộc trang; `group` chỉ thu hẹp `data` về một nhóm.",
    "Cuộc thi đã tổ chức có `archive` gồm số đội, số sinh viên, số trường và giải đã công bố.",
  ].join("\n\n"),
  tags: COMPETITION_PORTAL_TAGS,
  query: pageQuerySchema
    .extend({
      organizerUnitId: z.uuid().optional().meta({
        description: "Lọc theo đơn vị tổ chức (UUIDv7).",
      }),
      status: z.enum(PUBLIC_COMPETITION_STATUSES).optional().meta({
        description:
          "Lọc theo trạng thái công khai (`PUBLISHED`, `JUDGING`, `RESULTS_STAGED`, `RESULTS_PUBLISHED`, `ARCHIVED`). Không chấp nhận `DRAFT`.",
        example: "PUBLISHED",
      }),
      phase: z.enum(COMPETITION_PHASES).optional().meta({
        description: "`ONGOING`: chưa công bố kết quả; `PAST`: đã công bố kết quả hoặc lưu trữ.",
      }),
      year: z.coerce.number().int().min(MIN_YEAR).max(MAX_YEAR).optional().meta({
        description: "Năm mở vòng 1 theo giờ GMT+7.",
        example: 2026,
      }),
      groupBy: z.enum(COMPETITION_GROUP_BY).optional().meta({
        description: "Cách nhóm: đơn vị tổ chức, lĩnh vực hoặc năm.",
      }),
      group: z
        .string()
        .trim()
        .min(1)
        .max(50)
        .refine((value) => !value.includes("\u0000"), {
          message: "Không được chứa ký tự NUL.",
        })
        .optional()
        .meta({ description: "Khóa nhóm lấy từ `groups[].key`, dùng kèm `groupBy`." }),
      closingSoon: z.literal("true").optional().meta({
        description: "`true`: hạn đăng ký còn trong 7 ngày tới.",
      }),
      singleSchool: z.literal("true").optional().meta({
        description: "`true`: không bắt buộc liên trường (tối thiểu 1 trường).",
      }),
      hasDropSession: z.literal("true").optional().meta({
        description: "`true`: còn ít nhất một phiên ghép đội sắp tới.",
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
    })
    .refine(({ groupBy, group }) => group === undefined || isGroupKeyValid(groupBy, group), {
      path: ["group"],
      message: "Khóa nhóm không hợp lệ hoặc thiếu groupBy.",
    }),
  response: {
    status: 200,
    description: "Danh sách thẻ cuộc thi công khai có phân trang",
    schema: competitionPageSchema,
  },
  errors: ["ACCOUNT_SUSPENDED"],
});

export const competitionSlugParamsSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .refine((value) => !value.includes("\u0000"), {
      message: "Không được chứa ký tự NUL.",
    })
    .regex(/^[A-Za-z0-9_-]+$/, {
      message: "Slug chỉ được chứa chữ cái, chữ số, dấu gạch ngang hoặc gạch dưới.",
    })
    .meta({
      description: "Định danh URL duy nhất của cuộc thi.",
      example: "ud-hackathon-2026",
    }),
});

export const competitionRoundSchema = z.object({
  id: z.uuid(),
  seq: z.number().int().min(1),
  name: z.string(),
  status: z.enum(ROUND_STATUSES),
  opensAt: z.string().meta({ format: "date-time" }),
  submissionDeadline: z.string().meta({ format: "date-time" }),
  extensionCount: z.number().int().min(0).max(1),
  judgingDeadline: z.string().nullable().meta({ format: "date-time" }),
  mentoringEnabled: z.boolean(),
  mentorSessionsPerTeam: z.number().int().nullable(),
  resultsPublishAt: z.string().nullable().meta({ format: "date-time" }),
  resultsPublishedAt: z.string().nullable().meta({ format: "date-time" }),
});

export const competitionRubricCriterionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  tieBreakPriority: z.number().int(),
  displayOrder: z.number().int(),
});

export const competitionDropSessionSchema = z.object({
  id: z.uuid(),
  startsAt: z.string().meta({ format: "date-time" }),
  batch: z.number().int().min(0),
  status: z.enum(DROP_SESSION_STATUSES),
});

export const competitionDetailSchema = z
  .object({
    id: z.uuid(),
    slug: z.string().meta({ example: "ud-hackathon-2026" }),
    title: z.string().meta({ example: "UD Hackathon 2026" }),
    template: z.enum(COMPETITION_TEMPLATES),
    status: z.enum(COMPETITION_STATUSES),
    field: z.string().nullable().meta({ example: "AI & Data" }),
    registrationDeadline: z.string().meta({ format: "date-time" }),
    interSchoolRequirement: z.object({
      minTeamSize: z.number().int().min(1),
      maxTeamSize: z.number().int().min(1),
      minUniversities: z.number().int().min(1),
    }),
    eligibilitySummary: z.string().nullable(),
    prizeStructure: z.string().nullable(),
    contactEmail: z.string().nullable().meta({
      description: "Email liên hệ BTC tự công khai; `null` khi bỏ trống.",
    }),
    bannerUrl: z.string().nullable().optional(),
    appearance: competitionAppearanceSchema,
    councilRequired: z.boolean().optional(),
    rulesFileUrl: z.string().nullable().meta({
      example: "/api/v1/competitions/ud-hackathon-2026/rules-file",
    }),
    organizerUnit: competitionOrganizerUnitSchema,
    rounds: z.array(competitionRoundSchema),
    rubricCriteria: z.array(competitionRubricCriterionSchema),
    dropSessions: z.array(competitionDropSessionSchema),
  })
  .meta({ id: "CompetitionDetail" });

export const getCompetitionDetailEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/competitions/{slug}",
  operationId: "API-17",
  summary: "Xem chi tiết cuộc thi",
  description: [
    "Trả chi tiết cuộc thi gồm tóm lược 4 hạng mục, danh sách vòng thi theo `seq`, tiêu chí chấm, lịch Phiên ghép đội chính thức và liên kết thể lệ PDF (G02).",
    "Cuộc thi `DRAFT` chỉ hiển thị cho thành viên Ban Tổ Chức thuộc đúng đơn vị tổ chức; mọi đối tượng khác nhận `404 NOT_FOUND`.",
  ].join("\n\n"),
  tags: COMPETITION_PORTAL_TAGS,
  params: competitionSlugParamsSchema,
  response: {
    status: 200,
    description: "Chi tiết cuộc thi",
    schema: competitionDetailSchema,
  },
  errors: ["ACCOUNT_SUSPENDED", "NOT_FOUND"],
});

export const getCompetitionRulesFileEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/competitions/{slug}/rules-file",
  operationId: "API-18",
  summary: "Tải thể lệ PDF của cuộc thi",
  description: [
    "Tải tệp thể lệ PDF của cuộc thi dưới dạng `application/pdf` kèm `Content-Disposition: attachment` và `X-Content-Type-Options: nosniff` (G02).",
    "Cuộc thi `DRAFT` chỉ cho phép thành viên Ban Tổ Chức thuộc đúng đơn vị tổ chức; thiếu tệp hoặc ngoài phạm vi đều trả `404 NOT_FOUND`.",
  ].join("\n\n"),
  tags: COMPETITION_PORTAL_TAGS,
  params: competitionSlugParamsSchema,
  response: {
    status: 200,
    description:
      "Tệp thể lệ PDF (`application/pdf`, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`)",
    content: {
      "application/pdf": {
        schema: { type: "string", format: "binary" },
      },
    },
  },
  errors: ["ACCOUNT_SUSPENDED", "NOT_FOUND"],
});

export const getCompetitionBannerEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/competitions/{slug}/banner",
  operationId: "API-181",
  summary: "Tải ảnh bìa (banner) của cuộc thi",
  description:
    "Trả ảnh bìa PNG/JPEG/WebP của cuộc thi do Ban Tổ Chức tải lên. Cuộc thi DRAFT chỉ hiển thị cho thành viên Ban Tổ Chức thuộc đúng đơn vị.",
  tags: COMPETITION_PORTAL_TAGS,
  params: competitionSlugParamsSchema,
  response: {
    status: 200,
    description: "Ảnh bìa cuộc thi",
    content: {
      "image/png": { schema: { type: "string", format: "binary" } },
      "image/jpeg": { schema: { type: "string", format: "binary" } },
      "image/webp": { schema: { type: "string", format: "binary" } },
    },
  },
  errors: ["ACCOUNT_SUSPENDED", "NOT_FOUND"],
});

export const getCompetitionAppearanceAssetEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/competitions/{slug}/appearance/{asset}",
  operationId: "API-221",
  summary: "Tải logo, hình giải thưởng hoặc ảnh nền kết quả của cuộc thi",
  description:
    "Trả ảnh PNG/JPEG/WebP do Ban Tổ Chức tải lên, quyền xem như ảnh bìa (API-181). `v` khớp phiên bản hiện tại thì trình duyệt được nhớ ảnh.",
  tags: COMPETITION_PORTAL_TAGS,
  params: competitionSlugParamsSchema.extend({ asset: z.enum(APPEARANCE_ASSETS) }),
  query: z.object({ v: z.string().max(16).optional() }),
  response: {
    status: 200,
    description: "Ảnh của cuộc thi",
    content: {
      "image/png": { schema: { type: "string", format: "binary" } },
      "image/jpeg": { schema: { type: "string", format: "binary" } },
      "image/webp": { schema: { type: "string", format: "binary" } },
    },
  },
  errors: ["ACCOUNT_SUSPENDED", "NOT_FOUND"],
});
