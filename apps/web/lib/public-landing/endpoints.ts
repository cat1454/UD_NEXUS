// Hợp đồng API-177 và API-178 (#359): kết quả vừa công bố và số liệu tổng cho trang chủ khách. Không cần
// đăng nhập, không có điểm, thứ hạng hay dữ liệu cá nhân; giới hạn tần suất theo IP.
import { COMPETITION_RESULT_MEDALS } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const TAGS = ["Trang chủ khách"] as const;

export const RECENT_RESULTS_DEFAULT_LIMIT = 6;
export const RECENT_RESULTS_MAX_LIMIT = 12;

const winnerSchema = z.object({
  awardTitle: z.string(),
  medal: z.enum(COMPETITION_RESULT_MEDALS).nullable().meta({
    description: "Mức giải BTC chọn; `null` với giải không xếp hạng hoặc giải cũ",
  }),
  teamName: z.string(),
  logoUrl: z.string().nullable().meta({ description: "Đội chưa có logo công khai: luôn `null`" }),
  universities: z.array(z.string()).meta({
    description: "Mã trường của thành viên còn trong đội, mỗi mã một lần",
  }),
});

export const recentPublicResultsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/public/results/recent",
  operationId: "API-177",
  summary: "Kết quả vừa công bố cho trang chủ khách",
  description: [
    "Mỗi cuộc thi công khai một mục: vòng gần nhất đã thực sự công bố (`resultsPublishedAt`, không tính giờ hẹn) có đội AWARDED. Chỉ tính cuộc thi có đội đạt giải rồi mới áp `limit`; mới công bố trước, cùng giờ thì theo mã cuộc thi.",
    "Chỉ trường công khai: không có điểm, thứ hạng nội bộ hay thông tin cá nhân, không sắp theo điểm. Đội trong mục xếp theo mức giải (Vàng, Bạc, Đồng, không xếp hạng) rồi theo tên. Không có kết quả: `data` rỗng. Giới hạn 60 yêu cầu/phút/IP.",
  ].join("\n\n"),
  tags: TAGS,
  query: z.object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(RECENT_RESULTS_MAX_LIMIT)
      .default(RECENT_RESULTS_DEFAULT_LIMIT),
  }),
  response: {
    status: 200,
    description: "Kết quả vừa công bố",
    schema: z.object({
      data: z.array(
        z.object({
          competition: z.object({ slug: z.string(), title: z.string() }),
          publishedAt: z.iso.datetime(),
          winners: z.array(winnerSchema),
        }),
      ),
    }),
  },
  errors: ["VALIDATION_ERROR", "RATE_LIMITED"],
});

export const publicStatsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/public/stats",
  operationId: "API-178",
  summary: "Số liệu tổng cho trang chủ khách",
  description: [
    "`openCompetitions`: cuộc thi PUBLISHED còn hạn đăng ký (như API-16). `teams`: đội chưa rút (khác WITHDRAWN) của cuộc thi công khai, không tính đội lập từ Phiên ghép đội thử. `students`: người dùng ACTIVE duy nhất còn trong các đội đó (đã rời đội không tính). `universities`: số trường thực tế của những sinh viên này.",
    "Chỉ số tổng, không có dữ liệu cá nhân. Giới hạn 60 yêu cầu/phút/IP.",
  ].join("\n\n"),
  tags: TAGS,
  response: {
    status: 200,
    description: "Số liệu tổng",
    schema: z.object({
      data: z.object({
        openCompetitions: z.int().min(0),
        teams: z.int().min(0),
        students: z.int().min(0),
        universities: z.int().min(0),
      }),
    }),
  },
  errors: ["RATE_LIMITED"],
});

export const publicLandingEndpoints = [recentPublicResultsEndpoint, publicStatsEndpoint] as const;
