import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const tags = ["Thống kê"] as const;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

export const STATISTICS_GROUP_BY = ["YEAR", "UNIT", "UNIVERSITY"] as const;

/** Khóa của nhóm cuộc thi chưa có lịch vòng 1. */
export const NO_YEAR_KEY = "__none__";

const count = () => z.number().int().nonnegative();

const statisticsCountsSchema = z.object({
  competitions: count(),
  teams: count(),
  students: count(),
  submissions: count(),
  submittedTeams: count(),
  submissionRate: z.number().min(0).max(1).nullable().meta({
    description: "Tỷ lệ đội có nộp bài; `null` khi chưa có đội.",
  }),
  awards: count(),
});

const statisticsRowSchema = statisticsCountsSchema.extend({
  key: z.string().meta({ description: `Năm, UUID đơn vị, UUID trường hoặc \`${NO_YEAR_KEY}\`.` }),
  label: z.string().meta({ example: "Năm 2026" }),
});

const optionSchema = z.object({ id: z.uuid(), name: z.string() });

const statisticsSchema = z.object({
  scope: z.enum(["SYSTEM", "UNITS"]).meta({
    description: "`SYSTEM`: Quản trị viên; `UNITS`: các đơn vị người gọi là thành viên BTC.",
  }),
  filters: z.object({
    groupBy: z.enum(STATISTICS_GROUP_BY),
    year: z.number().int().nullable(),
    organizerUnitId: z.uuid().nullable(),
    universityId: z.uuid().nullable(),
  }),
  total: statisticsCountsSchema,
  rows: z.array(statisticsRowSchema),
  options: z.object({
    years: z.array(z.number().int()),
    units: z.array(optionSchema),
    universities: z.array(optionSchema),
  }),
});

export type CompetitionStatisticsReport = z.infer<typeof statisticsSchema>;
export type StatisticsCounts = z.infer<typeof statisticsCountsSchema>;
export type StatisticsGroupBy = (typeof STATISTICS_GROUP_BY)[number];

const statisticsQuery = z.object({
  groupBy: z.enum(STATISTICS_GROUP_BY).default("YEAR").meta({
    description: "Nhóm theo năm, đơn vị tổ chức hoặc trường tham gia.",
  }),
  year: z.coerce.number().int().min(MIN_YEAR).max(MAX_YEAR).optional().meta({
    description: "Năm mở vòng 1 theo giờ GMT+7.",
    example: 2026,
  }),
  organizerUnitId: z.uuid().optional().meta({ description: "Lọc theo đơn vị tổ chức." }),
  universityId: z.uuid().optional().meta({
    description: "Chỉ tính đội có thành viên trường này và sinh viên của trường.",
  }),
});

export type StatisticsQuery = z.infer<typeof statisticsQuery>;

const rules = [
  "Quản trị viên xem toàn hệ thống; thành viên BTC xem đơn vị mình và mọi đơn vị bên dưới (ADR-44); vai trò khác nhận 403.",
  "Không tính cuộc thi DRAFT, đội đã rút và đội lập từ phiên ghép đội thử. Đội liên trường có mặt ở từng trường nhưng chỉ tính một lần trong `total`.",
].join("\n\n");

export const competitionStatisticsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/stats/competitions",
  operationId: "API-201",
  summary: "Thống kê cuộc thi theo năm, đơn vị hoặc trường",
  description: rules,
  tags,
  query: statisticsQuery,
  response: { status: 200, description: "Số liệu tổng và từng nhóm", schema: statisticsSchema },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});

export const exportCompetitionStatisticsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/stats/competitions/export.xlsx",
  operationId: "API-202",
  summary: "Xuất Excel thống kê cuộc thi",
  description: `Cùng bộ lọc và số liệu với API-201.\n\n${rules}`,
  tags,
  query: statisticsQuery,
  response: {
    status: 200,
    description: "Thống kê cuộc thi (.xlsx)",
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
