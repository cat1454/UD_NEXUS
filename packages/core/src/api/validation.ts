import { z } from "zod";

import { ApiError } from "./errors";

// Thông điệp lỗi Zod hiển thị cho người dùng Việt Nam. Đặt một lần khi nạp core,
// áp dụng cho mọi lược đồ của Web, Realtime và Worker.
z.config(z.locales.vi());

/** Nơi chứa dữ liệu bị lỗi, giúp giao diện chỉ đúng ô cần sửa. */
export type InputLocation = "params" | "query" | "body" | "headers";

export interface FieldIssue {
  location: InputLocation;
  /** Đường dẫn tới trường lỗi, nối bằng dấu chấm (vd. `members.0.email`); rỗng nếu lỗi ở gốc. */
  field: string;
  message: string;
}

/** Đổi lỗi Zod thành `VALIDATION_ERROR` với `details.fields` liệt kê từng trường lỗi. */
export function validationError(location: InputLocation, error: z.ZodError): ApiError {
  const fields: FieldIssue[] = error.issues.map((issue) => ({
    location,
    field: issue.path.map(String).join("."),
    message: issue.message,
  }));
  return new ApiError("VALIDATION_ERROR", { details: { fields } });
}
