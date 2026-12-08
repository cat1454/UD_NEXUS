import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ApiError } from "./errors";
import { validationError, type FieldIssue } from "./validation";

function fieldsOf(error: ApiError): FieldIssue[] {
  return (error.details as { fields: FieldIssue[] }).fields;
}

describe("validationError", () => {
  const schema = z.object({
    name: z.string().min(2),
    members: z.array(z.object({ email: z.email() })),
  });

  it("đổi ZodError thành VALIDATION_ERROR kèm danh sách trường lỗi theo vị trí", () => {
    const result = schema.safeParse({ name: "a", members: [{ email: "x" }] });
    if (result.success) throw new Error("lược đồ phải báo lỗi");

    const error = validationError("body", result.error);

    expect(error).toBeInstanceOf(ApiError);
    expect(error.statusCode).toBe(400);
    expect(error.errorCode).toBe("VALIDATION_ERROR");
    const fields = fieldsOf(error);
    expect(fields.map(({ location, field }) => ({ location, field }))).toEqual([
      { location: "body", field: "name" },
      { location: "body", field: "members.0.email" },
    ]);
    expect(fields.every((issue) => issue.message.length > 0)).toBe(true);
  });

  it("dùng thông điệp tiếng Việt của Zod", () => {
    const result = z.object({ size: z.number().max(100) }).safeParse({ size: 101 });
    if (result.success) throw new Error("lược đồ phải báo lỗi");

    const [field] = fieldsOf(validationError("query", result.error));
    expect(field?.message).toMatch(/quá lớn|100/i);
    expect(field?.message).not.toMatch(/too big/i);
  });

  it("ghi field rỗng khi lỗi ở gốc dữ liệu", () => {
    const result = z.object({}).safeParse("not an object");
    if (result.success) throw new Error("lược đồ phải báo lỗi");

    const [field] = fieldsOf(validationError("body", result.error));
    expect(field).toMatchObject({ location: "body", field: "" });
  });
});
