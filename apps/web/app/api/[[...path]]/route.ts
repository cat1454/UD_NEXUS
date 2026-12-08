import { ApiError, CORRELATION_ID_HEADER, resolveCorrelationId } from "@ud-nexus/core";

import { errorResponse } from "@/lib/api/route";

// Đường dẫn /api/* chưa có Route Handler trả 404 NOT_FOUND theo cấu trúc lỗi chung,
// thay vì trang 404 HTML mặc định của Next. Route tĩnh (vd. /api/docs) được ưu tiên hơn route này.
function notFound(request: Request): Response {
  const correlationId = resolveCorrelationId(request.headers.get(CORRELATION_ID_HEADER));
  return errorResponse(new ApiError("NOT_FOUND"), request, correlationId);
}

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
