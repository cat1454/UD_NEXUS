import type { ErrorCode } from "@ud-nexus/core";
import type { z } from "zod";

export type HttpMethod = "get" | "post" | "put" | "patch" | "delete";

type ObjectSchema = z.ZodObject;

export interface EndpointResponse {
  status: 200 | 201 | 202 | 204 | 302;
  description: string;
  /** Lược đồ thân response; bỏ trống với 204 hoặc chuyển hướng. */
  schema?: z.ZodType;
  /** Khai báo media type tùy chỉnh (vd. `application/pdf` nhị phân) thay cho `application/json`. */
  content?: Record<string, { schema: z.ZodType | { type: "string"; format: "binary" } }>;
  headers?: ObjectSchema;
}

/**
 * Hợp đồng của một endpoint REST (API-first, 04-phuong-phap.md). Cùng một khai báo dùng để
 * kiểm tra dữ liệu vào trong `apiRoute` và sinh tài liệu OpenAPI, nên hai bên không lệch nhau.
 */
export interface Endpoint<
  P extends ObjectSchema | undefined = ObjectSchema | undefined,
  Q extends ObjectSchema | undefined = ObjectSchema | undefined,
  B extends z.ZodType | undefined = z.ZodType | undefined,
  H extends ObjectSchema | undefined = ObjectSchema | undefined,
> {
  method: HttpMethod;
  /** Đường dẫn đầy đủ theo cú pháp OpenAPI, tham số đặt trong ngoặc nhọn: `/api/v1/teams/{teamId}`. */
  path: `/api/${string}`;
  summary: string;
  description?: string;
  tags: readonly string[];
  /** Mã chức năng/endpoint trong thiết kế (vd. API-01) để tra ngược Tab 2. */
  operationId?: string;
  params?: P;
  query?: Q;
  body?: B;
  readBody?: (request: Request) => Promise<{ value: unknown; size: number }>;
  /** Explicit request media types for non-JSON bodies such as multipart uploads. */
  requestContent?: Record<string, { schema: z.ZodType | { type: "string"; format: "binary" } }>;
  headers?: H;
  response: EndpointResponse;
  /** Các phản hồi thành công bổ sung (vd. 200 idempotent bên cạnh 201 tạo mới ở API-167). */
  alternateResponses?: readonly EndpointResponse[];
  /** Mã lỗi nghiệp vụ endpoint có thể trả, ngoài VALIDATION_ERROR và INTERNAL_ERROR tự thêm. */
  errors?: readonly ErrorCode[];
  /** Giới hạn kích thước thân JSON tính theo byte; mặc định 256 KiB nếu không khai báo (M-1 của T-112). */
  maxBodyBytes?: number;
}

/** Khai báo endpoint, giữ nguyên kiểu lược đồ để `apiRoute` suy ra kiểu params/query/body. */
export function defineEndpoint<
  P extends ObjectSchema | undefined = undefined,
  Q extends ObjectSchema | undefined = undefined,
  B extends z.ZodType | undefined = undefined,
  H extends ObjectSchema | undefined = undefined,
>(endpoint: Endpoint<P, Q, B, H>): Endpoint<P, Q, B, H> {
  return endpoint;
}
