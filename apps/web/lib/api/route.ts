import {
  ApiError,
  CORRELATION_ID_HEADER,
  resolveCorrelationId,
  toErrorBody,
  validationError,
  type InputLocation,
} from "@ud-nexus/core";
import { inspect } from "node:util";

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
export interface ApiRouteOptions {
  /**
   * Chạy trước khi đọc thân request (M-1 của T-112): xác thực phiên và đếm hạn mức để người chưa đăng
   * nhập hoặc đã hết lượt không làm máy chủ đọc thân lớn. Ném `ApiError` để trả lỗi.
   */
  readonly beforeBody?: (request: Request, correlationId: string) => Promise<void>;
}

export function apiRoute<E extends Endpoint>(
  endpoint: E,
  handler: ApiHandler<E>,
  options: ApiRouteOptions = {},
) {
  return authorizedApiRoute(endpoint, () => handler, options);
}

/** Kiểm quyền trước khi đọc body. Chỉ đọc và kiểm params khi cần, sau khi xác thực phiên. */
export function authorizedApiRoute<E extends Endpoint>(
  endpoint: E,
  authorize: (
    request: Request,
    readParams: () => Promise<ApiRequestInput<E>["params"]>,
  ) => ApiHandler<E> | Promise<ApiHandler<E>>,
  options: ApiRouteOptions = {},
) {
  return async (request: Request, context?: RouteHandlerContext): Promise<Response> => {
    const correlationId = resolveCorrelationId(request.headers.get(CORRELATION_ID_HEADER));
    try {
      await options.beforeBody?.(request, correlationId);
      let params: Promise<ApiRequestInput<E>["params"]> | undefined;
      const readParams = () => (params ??= parseParams(endpoint, context));
      const handle = await authorize(request, readParams);
      const input = await parseInput(endpoint, request, await readParams());
      const response = await handle({ ...input, request, correlationId });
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
  if (body.statusCode >= 500)
    logServerError(error, { method: request.method, path, correlationId });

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

const DEFAULT_MAX_JSON_BODY_BYTES = 256 * 1024;

async function parseParams<E extends Endpoint>(
  endpoint: E,
  context: RouteHandlerContext | undefined,
): Promise<ApiRequestInput<E>["params"]> {
  const params =
    endpoint.params === undefined
      ? undefined
      : parseWith(endpoint.params, "params", (await context?.params) ?? {});
  return params as ApiRequestInput<E>["params"];
}

async function parseInput<E extends Endpoint>(
  endpoint: E,
  request: Request,
  params: ApiRequestInput<E>["params"],
): Promise<Pick<ApiRequestInput<E>, "params" | "query" | "body">> {
  const query = parseWith(endpoint.query, "query", searchParamsToObject(request.url));
  const body =
    endpoint.body === undefined
      ? undefined
      : parseWith(
          endpoint.body,
          "body",
          await readJsonBody(request, endpoint.maxBodyBytes ?? DEFAULT_MAX_JSON_BODY_BYTES),
        );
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

/**
 * Thân rỗng trả `undefined` để lược đồ tự quyết (body tùy chọn thì hợp lệ). JSON hỏng là lỗi dữ liệu
 * (400); lỗi đọc luồng như client ngắt kết nối thì để rơi xuống 500.
 */
async function readJsonBody(request: Request, limit: number): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > limit) {
    void request.body?.cancel().catch(() => {});
    throw new ApiError("PAYLOAD_TOO_LARGE");
  }
  if (!request.body) return undefined;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        throw new ApiError("PAYLOAD_TOO_LARGE");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  if (text.trim() === "") return undefined;
  try {
    return JSON.parse(text) as unknown;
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

interface LogContext {
  method: string;
  path: string;
  correlationId: string;
}

const MAX_CAUSE_DEPTH = 3;

/**
 * Log có cấu trúc tối thiểu cho response 5xx; T-082 thay bằng logger chung. `ApiError` 5xx là lỗi có
 * chủ đích (vd. SERVICE_NOT_READY) nên ghi mức warn. Không được ném lỗi, nếu không response 500 JSON
 * sẽ thành trang lỗi mặc định của Next.
 */
function logServerError(error: unknown, context: LogContext): void {
  try {
    const intended = error instanceof ApiError;
    const entry = JSON.stringify({
      level: intended ? "warn" : "error",
      msg: intended ? "Trả lỗi 5xx có chủ đích" : "Lỗi không xử lý trong Route Handler",
      ...context,
      ...(intended ? { errorCode: error.errorCode } : {}),
      error: describeError(error, 0),
    });
    if (intended) console.warn(entry);
    else console.error(entry);
  } catch {
    console.error(
      JSON.stringify({ level: "error", msg: "Không ghi được chi tiết lỗi", ...context }),
    );
  }
}

function describeError(error: unknown, depth: number): unknown {
  if (!(error instanceof Error)) return inspect(error, { depth: 3, breakLength: Infinity });
  return {
    name: error.name,
    message: error.message,
    stack: error.stack,
    ...(error.cause !== undefined && depth < MAX_CAUSE_DEPTH
      ? { cause: describeError(error.cause, depth + 1) }
      : {}),
  };
}
