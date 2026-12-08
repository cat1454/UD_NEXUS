import {
  ApiError,
  CORRELATION_ID_HEADER,
  resolveCorrelationId,
  toErrorBody,
  validationError,
  type InputLocation,
} from "@ud-nexus/core";
import type { z } from "zod";

import type { Endpoint } from "./endpoint";

type Infer<T> = T extends z.ZodType ? z.output<T> : undefined;

// Lấy kiểu lược đồ từ tham số generic của Endpoint thay vì từ thuộc tính tùy chọn `params?`,
// nếu không kiểu luôn kèm `| undefined` và handler phải kiểm thừa.
type SchemaOf<E, K extends "params" | "query" | "body"> =
  E extends Endpoint<infer P, infer Q, infer B> ? { params: P; query: Q; body: B }[K] : never;

export interface ApiRequestInput<E extends Endpoint> {
  params: Infer<SchemaOf<E, "params">>;
  query: Infer<SchemaOf<E, "query">>;
  body: Infer<SchemaOf<E, "body">>;
  request: Request;
  correlationId: string;
}

export type ApiHandler<E extends Endpoint> = (
  input: ApiRequestInput<E>,
) => Response | Promise<Response>;

/** Ngữ cảnh Next truyền vào Route Handler; route tĩnh vẫn có `params` rỗng. */
export interface RouteHandlerContext {
  params: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Bọc Route Handler theo quy ước Tab 2 mục 2.1:
 * - nhận hoặc sinh X-Correlation-Id và trả lại trong header của mọi response;
 * - kiểm params, query, body bằng lược đồ Zod của endpoint, sai trả 400 VALIDATION_ERROR;
 * - bộ xử lý lỗi tập trung: `ApiError` thành đúng mã HTTP, lỗi khác thành 500 INTERNAL_ERROR.
 */
export function apiRoute<E extends Endpoint>(endpoint: E, handler: ApiHandler<E>) {
  return async (request: Request, context: RouteHandlerContext): Promise<Response> => {
    const correlationId = resolveCorrelationId(request.headers.get(CORRELATION_ID_HEADER));
    try {
      const input = await parseInput(endpoint, request, context);
      const response = await handler({ ...input, request, correlationId });
      return withHeader(response, CORRELATION_ID_HEADER, correlationId);
    } catch (error) {
      return errorResponse(error, request, correlationId);
    }
  };
}

/** Trả lỗi theo cấu trúc chung khi không đi qua `apiRoute` (vd. route bắt mọi đường dẫn). */
export function errorResponse(error: unknown, request: Request, correlationId: string): Response {
  const path = new URL(request.url).pathname;
  const body = toErrorBody(error, { path, correlationId });
  if (body.statusCode >= 500) logServerError(error, request.method, path, correlationId);

  const headers = new Headers({ [CORRELATION_ID_HEADER]: correlationId });
  const retryAfter = body.details?.retryAfterSeconds;
  if (
    body.errorCode === "RATE_LIMITED" &&
    typeof retryAfter === "number" &&
    Number.isFinite(retryAfter) &&
    retryAfter >= 0
  ) {
    headers.set("retry-after", String(Math.ceil(retryAfter)));
  }
  return Response.json(body, { status: body.statusCode, headers });
}

async function parseInput<E extends Endpoint>(
  endpoint: E,
  request: Request,
  context: RouteHandlerContext,
): Promise<Pick<ApiRequestInput<E>, "params" | "query" | "body">> {
  const params = parseWith(endpoint.params, "params", await context.params);
  const query = parseWith(endpoint.query, "query", searchParamsToObject(request.url));
  const body =
    endpoint.body === undefined
      ? undefined
      : parseWith(endpoint.body, "body", await readJson(request));
  return { params, query, body } as Pick<ApiRequestInput<E>, "params" | "query" | "body">;
}

function parseWith(schema: z.ZodType | undefined, location: InputLocation, value: unknown) {
  if (schema === undefined) return undefined;
  const result = schema.safeParse(value);
  if (!result.success) throw validationError(location, result.error);
  return result.data;
}

/**
 * Tham số xuất hiện một lần giữ dạng chuỗi, lặp lại (`?tag=a&tag=b`) gộp thành mảng.
 * Dùng Object.fromEntries để khóa như `__proto__` thành thuộc tính thường, không đổi prototype.
 */
function searchParamsToObject(url: string): Record<string, string | string[]> {
  const searchParams = new URL(url).searchParams;
  return Object.fromEntries(
    [...new Set(searchParams.keys())].map((key) => {
      const values = searchParams.getAll(key);
      return [key, values.length === 1 ? (values[0] ?? "") : values];
    }),
  );
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return (await request.json()) as unknown;
  } catch {
    throw new ApiError("VALIDATION_ERROR", {
      details: {
        fields: [{ location: "body", field: "", message: "Thân request không phải JSON hợp lệ." }],
      },
    });
  }
}

/** Response.redirect() và fetch() có header bất biến nên tạo Response mới thay vì sửa trực tiếp. */
function withHeader(response: Response, name: string, value: string): Response {
  const headers = new Headers(response.headers);
  headers.set(name, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// Log có cấu trúc tối thiểu cho lỗi 5xx; T-082 thay bằng logger chung.
function logServerError(error: unknown, method: string, path: string, correlationId: string) {
  console.error(
    JSON.stringify({
      level: "error",
      msg: "Lỗi không xử lý trong Route Handler",
      correlationId,
      method,
      path,
      error:
        error instanceof Error
          ? { name: error.name, message: error.message, stack: error.stack }
          : String(error),
    }),
  );
}
