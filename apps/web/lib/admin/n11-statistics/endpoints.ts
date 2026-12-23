import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const tags = ["Quản trị Đại học Đà Nẵng"] as const;
const ratioSchema = z.object({
  numerator: z.number().int().nonnegative(),
  denominator: z.number().int().nonnegative(),
  value: z.number().min(0).max(1).nullable(),
});
const universityRateSchema = ratioSchema.extend({
  universityId: z.uuid(),
  universityName: z.string(),
});
const metricSchema = z.object({
  dropToTeamRate: ratioSchema,
  interSchoolRateByUniversity: z.array(universityRateSchema),
  firstSubmitValidRate: ratioSchema,
  reportsPer1000Messages: z.object({
    reportCount: z.number().int().nonnegative(),
    messageCount: z.number().int().nonnegative(),
    value: z.number().nonnegative().nullable(),
  }),
});
const dataQualitySchema = z.object({
  firstSubmitLegacyUnknown: z.number().int().nonnegative(),
  firstSubmitUnobservable: z.number().int().nonnegative(),
  dropTeamsExcludedMissingSource: z.number().int().nonnegative(),
});

export const organizerN11StatsSchema = z.object({
  competitionId: z.uuid(),
  metrics: metricSchema.extend({
    setupDuration: z.discriminatedUnion("status", [
      z.object({ status: z.literal("MEASURED"), valueHours: z.number() }),
      z.object({ status: z.literal("NOT_PUBLISHED"), valueHours: z.null() }),
      z.object({ status: z.literal("AUDIT_MISSING"), valueHours: z.null() }),
    ]),
  }),
  dataQuality: dataQualitySchema,
});

const dateBoundary = (description: string) =>
  z.iso
    .datetime({ offset: true })
    .optional()
    .meta({ description, example: "2026-12-16T00:00:00+07:00" });
const rangeQuery = z
  .object({
    from: dateBoundary("Mốc bắt đầu, bao gồm; lọc theo thời điểm nguồn của từng chỉ số."),
    to: dateBoundary("Mốc kết thúc, bao gồm; lọc theo thời điểm nguồn của từng chỉ số."),
  })
  .refine(
    ({ from, to }) => from === undefined || to === undefined || Date.parse(from) <= Date.parse(to),
    { message: "`to` phải bằng hoặc sau `from`.", path: ["to"] },
  );

const adminN11StatsSchema = z.object({
  period: z.object({ from: z.string().nullable(), to: z.string().nullable() }),
  universities: z.array(z.object({ universityId: z.uuid(), code: z.string(), name: z.string() })),
  pairs: z.array(
    z.object({
      universityIds: z.tuple([z.uuid(), z.uuid()]),
      teamCount: z.number().int().nonnegative(),
    }),
  ),
  metrics: metricSchema.extend({
    setupDuration: z.object({
      meanHours: z.number().nonnegative().nullable(),
      sampleSize: z.number().int().nonnegative(),
      draftCount: z.number().int().nonnegative(),
      publishedAuditMissingCount: z.number().int().nonnegative(),
    }),
  }),
  dataQuality: dataQualitySchema,
});

export type AdminN11Report = z.infer<typeof adminN11StatsSchema>;
export type OrganizerN11Report = z.infer<typeof organizerN11StatsSchema>;
export type RateRow = z.infer<typeof universityRateSchema>;

export const adminN11StatsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/admin/stats/inter-school-matrix",
  operationId: "API-129",
  summary: "Ma trận kết nối liên trường và chỉ số N11 toàn hệ thống",
  description:
    "Chỉ Quản trị viên Đại học Đà Nẵng. from/to là ISO-8601 có múi giờ, bao gồm hai đầu; mỗi chỉ số lọc theo mốc sự kiện đã quy định trong hợp đồng N11.",
  tags,
  query: rangeQuery,
  response: {
    status: 200,
    description: "Ma trận đội theo cặp trường và chỉ số toàn hệ thống",
    schema: adminN11StatsSchema,
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});

export const exportAdminN11StatsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/admin/stats/inter-school-matrix/export.xlsx",
  operationId: "API-203",
  summary: "Xuất Excel ma trận liên trường và chỉ số N11",
  description: "Chỉ Quản trị viên Đại học Đà Nẵng. Cùng bộ lọc và số liệu với API-129.",
  tags,
  query: rangeQuery,
  response: {
    status: 200,
    description: "Ma trận liên trường, tỷ lệ theo trường và chỉ số (.xlsx)",
    content: {
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
        schema: { type: "string", format: "binary" },
      },
    },
    headers: z.object({
      "Cache-Control": z.string(),
      "Content-Disposition": z.string(),
      "X-Content-Type-Options": z.literal("nosniff"),
    }),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});
