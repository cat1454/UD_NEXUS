import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const TAGS = ["Hệ thống"] as const;

const checkStatus = z.enum(["ok", "fail"]);

export const healthLiveEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/health/live",
  operationId: "API-130",
  summary: "Kiểm tra tiến trình còn chạy",
  description: [
    "Không kiểm phụ thuộc nào: trả 200 khi tiến trình Web còn phục vụ được HTTP.",
    "Alias `/api/health/live` cho cấu hình giám sát cũ. Realtime và Worker mở `/health/live` trên cổng nội bộ (4001, 4002).",
  ].join("\n\n"),
  tags: TAGS,
  response: {
    status: 200,
    description: "Tiến trình còn chạy",
    schema: z.object({ status: z.literal("ok") }),
  },
});

export const healthReadyEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/health/ready",
  operationId: "API-131",
  summary: "Kiểm tra sẵn sàng phục vụ",
  description: [
    "Kiểm CSDL (`SELECT 1`) và Redis (`PING`), mỗi phép tối đa 2 giây. Docker Compose dùng endpoint này làm healthcheck.",
    "Phụ thuộc hỏng trả 503 `SERVICE_NOT_READY`, `details.checks` cho biết phụ thuộc nào hỏng.",
    "Alias `/api/health/ready`. Realtime (`db`, `redis`) và Worker (`redis`, `queue`) mở `/health/ready` trên cổng nội bộ.",
  ].join("\n\n"),
  tags: TAGS,
  response: {
    status: 200,
    description: "Mọi phụ thuộc sẵn sàng",
    schema: z.object({ status: z.literal("ok"), db: checkStatus, redis: checkStatus }),
  },
  errors: ["SERVICE_NOT_READY"],
});
