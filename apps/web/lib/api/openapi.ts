import { ERROR_CATALOG, errorBodySchema, type ErrorCode } from "@ud-nexus/core";
import { z } from "zod";
import { createDocument, type ZodOpenApiObject, type ZodOpenApiOperationObject } from "zod-openapi";

import type { Endpoint } from "./endpoint";

export type OpenApiDocument = ReturnType<typeof createDocument>;

const API_DESCRIPTION = [
  "Hợp đồng REST của UD_NEXUS. Quy ước đầy đủ ở Tab 2 mục 2.1 (`docs/design/02-tai-lieu-api.md`).",
  "",
  "- **Lỗi:** mọi lỗi trả `ErrorResponse` gồm `statusCode`, `errorCode`, `message`, `hint`, `details?`, `timestamp`, `path`, `correlationId`.",
  "- **Mã tương quan:** gửi header `X-Correlation-Id` (8–128 ký tự `A-Z a-z 0-9 . _ : -`) hoặc để máy chủ sinh; mã được trả lại trong header response.",
  "- **Phân trang:** `page` từ 1, `size` mặc định 20, tối đa 100; danh sách trả `{ data, meta: { page, size, total, totalPages } }`.",
].join("\n");

// API-132/N13: mọi operation mô tả header X-Correlation-Id ở cả request (tùy chọn) và response.
const CORRELATION_HEADER_NAME = "X-Correlation-Id";
const correlationIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9._:-]{8,128}$/)
  .meta({
    id: "CorrelationId",
    description:
      "Mã tương quan. Request: tùy chọn, mã không hợp lệ bị thay bằng UUID mới. Response: luôn có, trùng `correlationId` của lỗi.",
    example: "0b7c1f7e-3c55-4d0e-9f53-6a4c0e2f9d11",
  });
const requestHeaders = z.object({ [CORRELATION_HEADER_NAME]: correlationIdSchema.optional() });
const responseHeaders = z.object({ [CORRELATION_HEADER_NAME]: correlationIdSchema });

/** Sinh tài liệu OpenAPI 3.1 từ danh sách endpoint đã khai báo bằng `defineEndpoint`. */
export function buildOpenApiDocument(endpoints: readonly Endpoint[]): OpenApiDocument {
  const paths: NonNullable<ZodOpenApiObject["paths"]> = {};
  const operationIds = new Set<string>();
  for (const endpoint of endpoints) {
    assertPathParams(endpoint);
    if (endpoint.operationId !== undefined) {
      if (operationIds.has(endpoint.operationId)) {
        throw new Error(`operationId trùng: ${endpoint.operationId}`);
      }
      operationIds.add(endpoint.operationId);
    }
    const pathItem = (paths[endpoint.path] ??= {});
    if (pathItem[endpoint.method] !== undefined) {
      throw new Error(`Endpoint trùng: ${endpoint.method.toUpperCase()} ${endpoint.path}`);
    }
    pathItem[endpoint.method] = toOperation(endpoint);
  }

  return createDocument({
    openapi: "3.1.0",
    info: { title: "UD_NEXUS API", version: "1.0.0", description: API_DESCRIPTION },
    paths,
    components: { schemas: { ErrorResponse: errorBodySchema } },
  });
}

/** Tham số `{...}` trên path phải trùng khóa của lược đồ params, nếu không runtime luôn trả 400. */
function assertPathParams(endpoint: Endpoint): void {
  const inPath = [...endpoint.path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]).sort();
  const inSchema = Object.keys(endpoint.params?.shape ?? {}).sort();
  if (inPath.join(",") !== inSchema.join(",")) {
    throw new Error(
      `${endpoint.method.toUpperCase()} ${endpoint.path}: tham số trên path [${inPath.join(", ")}] ` +
        `khác lược đồ params [${inSchema.join(", ")}]`,
    );
  }
}

function buildResponseEntry(response: Endpoint["response"]) {
  const content =
    response.content ??
    (response.schema === undefined
      ? undefined
      : { "application/json": { schema: response.schema } });

  return {
    description: response.description,
    headers:
      response.headers === undefined
        ? responseHeaders
        : responseHeaders.extend(response.headers.shape),
    ...(content === undefined ? {} : { content }),
  };
}

function toOperation(endpoint: Endpoint): ZodOpenApiOperationObject {
  const { response, alternateResponses } = endpoint;
  const alternateEntries = Object.fromEntries(
    (alternateResponses ?? []).map((item) => [String(item.status), buildResponseEntry(item)]),
  );

  return {
    summary: endpoint.summary,
    ...(endpoint.description === undefined ? {} : { description: endpoint.description }),
    ...(endpoint.operationId === undefined ? {} : { operationId: endpoint.operationId }),
    tags: [...endpoint.tags],
    requestParams: {
      ...(endpoint.params === undefined ? {} : { path: endpoint.params }),
      ...(endpoint.query === undefined ? {} : { query: endpoint.query }),
      header:
        endpoint.headers === undefined
          ? requestHeaders
          : requestHeaders.extend(endpoint.headers.shape),
    },
    ...(endpoint.body === undefined && endpoint.requestContent === undefined
      ? {}
      : {
          requestBody: {
            // Khớp runtime: `apiRoute` cho thân rỗng đi qua lược đồ, nên chỉ bắt buộc khi lược đồ từ chối undefined.
            required:
              endpoint.requestContent !== undefined ||
              (endpoint.body !== undefined && !endpoint.body.safeParse(undefined).success),
            content:
              endpoint.requestContent ??
              (endpoint.body === undefined
                ? {}
                : { "application/json": { schema: endpoint.body } }),
          },
        }),
    responses: {
      ...alternateEntries,
      [String(response.status)]: buildResponseEntry(response),
      ...errorResponses(endpoint),
    },
  };
}

/** Gộp mã lỗi theo HTTP status: OpenAPI chỉ cho một response mỗi status. */
function errorResponses(endpoint: Endpoint) {
  const hasInput =
    endpoint.params !== undefined ||
    endpoint.query !== undefined ||
    endpoint.body !== undefined ||
    endpoint.requestContent !== undefined ||
    endpoint.headers !== undefined;
  const codes = new Set<ErrorCode>([
    ...(hasInput ? (["VALIDATION_ERROR"] as const) : []),
    ...(endpoint.body ? (["PAYLOAD_TOO_LARGE"] as const) : []),
    ...(endpoint.errors ?? []),
    // Request ghi đã đăng nhập đều chịu mức trần chung trong guard (T-502).
    ...(endpoint.errors?.includes("CSRF_INVALID") ? (["RATE_LIMITED"] as const) : []),
    "INTERNAL_ERROR",
  ]);

  const byStatus = new Map<number, ErrorCode[]>();
  for (const code of codes) {
    const status = ERROR_CATALOG[code].status;
    byStatus.set(status, [...(byStatus.get(status) ?? []), code]);
  }

  return Object.fromEntries(
    [...byStatus].map(([status, statusCodes]) => [
      String(status),
      {
        description: statusCodes
          .map((code) => `\`${code}\`: ${ERROR_CATALOG[code].message}`)
          .join("\n\n"),
        headers: responseHeaders,
        content: { "application/json": { schema: errorBodySchema } },
      },
    ]),
  );
}
