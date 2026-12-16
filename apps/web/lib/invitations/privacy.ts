import { randomUUID } from "node:crypto";
import { ApiError, CORRELATION_ID_HEADER } from "@ud-nexus/core";
import type { Endpoint } from "@/lib/api/endpoint";
import { apiRoute, type ApiHandler, type RouteHandlerContext } from "@/lib/api/route";

/** URL bí mật chỉ được đọc từ params, không truyền vào error path của apiRoute. */
export function invitationLogSafeRequest(request: Request): Request {
  const url = new URL(request.url);
  url.pathname = "/api/v1/invitations/{token}/accept";
  url.search = "";
  url.hash = "";
  const headers = new Headers(request.headers);
  // Không phản chiếu correlation ID do client đưa vào route chứa token.
  headers.set(CORRELATION_ID_HEADER, randomUUID());
  headers.delete("referer");
  return new Request(url, { method: request.method, headers });
}

/** API-81 dùng catalog chuẩn, không đưa payload SMTP/Prisma vào message, details hoặc cause. */
export function invitationPublicError(error: unknown): ApiError {
  if (error instanceof ApiError && error.errorCode === "RATE_LIMITED") {
    const retryAfterSeconds = error.details?.retryAfterSeconds;
    if (typeof retryAfterSeconds === "number" && Number.isFinite(retryAfterSeconds)) {
      return new ApiError("RATE_LIMITED", { details: { retryAfterSeconds } });
    }
  }
  return new ApiError(error instanceof ApiError ? error.errorCode : "INTERNAL_ERROR");
}

/** Giữ token ngoài pathname và cause của lớp apiRoute trong mọi nhánh xử lý API-81. */
export function invitationApiRoute<E extends Endpoint>(endpoint: E, handler: ApiHandler<E>) {
  return async (request: Request, context?: RouteHandlerContext) => {
    const safeRequest = invitationLogSafeRequest(request);
    const safeHandler: ApiHandler<E> = async (input) => {
      try {
        return await handler(input);
      } catch (error) {
        throw invitationPublicError(error);
      }
    };
    const response = await apiRoute(endpoint, safeHandler)(safeRequest, context);
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("Referrer-Policy", "no-referrer");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}
