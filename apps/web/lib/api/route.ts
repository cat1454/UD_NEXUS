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
import { logHttp } from "./telemetry";

type Infer<T> = T extends z.ZodType ? z.output<T> : undefined;

// Lấy kiểu lược đồ từ tham số generic của Endpoint thay vì từ thuộc tính tùy chọn `params?`,
// nếu không kiểu luôn kèm `| undefined` và handler phải kiểm thừa.
type SchemaOf<E, K extends "params" | "query" | "body" | "headers"> =
  E extends Endpoint<infer P, infer Q, infer B, infer H>
    ? { params: P; query: Q; body: B; headers: H }[K]
    : never;

export interface ApiRequestInput<E extends Endpoint> {
  params: Infer<SchemaOf<E, "params">>;
  query: Infer<SchemaOf<E, "query">>;
  body: Infer<SchemaOf<E, "body">>;
  readonly bodyBytes?: number;
  headers: Infer<SchemaOf<E, "headers">>;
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
    const start = performance.now();
    const correlationId = resolveCorrelationId(request.headers.get(CORRELATION_ID_HEADER));
    try {
      await options.beforeBody?.(request, correlationId);
      let params: Promise<ApiRequestInput<E>["params"]> | undefined;
      const readParams = () => (params ??= parseParams(endpoint, context));
      const handle = await authorize(request, readParams);
      const input = await parseInput(endpoint, request, await readParams());
      const headers = parseHeaders(endpoint, request);
      const response = await handle({ ...input, headers, request, correlationId });
      const result = withHeader(response, CORRELATION_ID_HEADER, correlationId);
      logHttp(
        request,
        correlationId,
        result.status,
        start,
        endpoint.operationId,
        undefined,
        undefined,
        endpoint.path,
      );
      return result;
    } catch (error) {
      return errorResponse(
        error,
        request,
        correlationId,
        start,
        endpoint.operationId,
        endpoint.path,
      );
    }
  };
}

/** Trả lỗi theo cấu trúc chung khi không đi qua `apiRoute` (vd. route bắt mọi đường dẫn). */
export function errorResponse(
  error: unknown,
  request: Request,
  correlationId: string,
  start = performance.now(),
  operationId?: string,
  route?: string,
): Response {
  const path = new URL(request.url).pathname;
  const body = toErrorBody(error, { path, correlationId });
  logHttp(
    request,
    correlationId,
    body.statusCode,
    start,
    operationId,
    body.errorCode,
    error,
    route,
  );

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

export const DEFAULT_MAX_JSON_BODY_BYTES = 256 * 1024;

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
): Promise<Pick<ApiRequestInput<E>, "params" | "query" | "body" | "bodyBytes">> {
  const query = parseWith(endpoint.query, "query", searchParamsToObject(request.url));
  const raw =
    endpoint.body === undefined
      ? undefined
      : endpoint.readBody
        ? await endpoint.readBody(request)
        : await readJsonBody(request, endpoint.maxBodyBytes ?? DEFAULT_MAX_JSON_BODY_BYTES);
  const body = parseWith(endpoint.body, "body", raw?.value);
  return { params, query, body, bodyBytes: raw?.size ?? 0 } as Pick<
    ApiRequestInput<E>,
    "params" | "query" | "body" | "bodyBytes"
  >;
}

function parseHeaders<E extends Endpoint>(
  endpoint: E,
  request: Request,
): ApiRequestInput<E>["headers"] {
  const schema = endpoint.headers;
  const headers =
    schema === undefined
      ? undefined
      : parseWith(
          schema,
          "headers",
          Object.fromEntries(
            Object.keys(schema.shape).map((name) => [name, request.headers.get(name) ?? undefined]),
          ),
        );
  return headers as ApiRequestInput<E>["headers"];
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
export async function readJsonBody(
  request: Request,
  limit: number,
): Promise<{ value: unknown; size: number } | undefined> {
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
    return { value: JSON.parse(text) as unknown, size };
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
