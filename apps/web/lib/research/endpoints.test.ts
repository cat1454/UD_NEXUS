import { describe, expect, it } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";

import { createResearchProjectEndpoint, updateResearchProjectEndpoint } from "./endpoints";

const draft = { title: "Đề tài", summary: "Tóm tắt" };

describe("R01 · hợp đồng thuyết minh", () => {
  it.each([
    {},
    { title: "Tên" },
    { summary: "Nội dung" },
    { ...draft, title: "  " },
    { ...draft, summary: null },
    { ...draft, leadId: "khác" },
  ])("API-135 từ chối %j", (body) => {
    expect(createResearchProjectEndpoint.body?.safeParse(body).success).toBe(false);
  });

  it.each([
    {},
    { title: null },
    { summary: "\t" },
    { method: 1 },
    { advisorId: "" },
    { unitId: "abc" },
    { status: "DRAFT" },
    { leadId: null },
  ])("API-136 từ chối %j", (body) => {
    expect(updateResearchProjectEndpoint.body?.safeParse(body).success).toBe(false);
  });

  it("API-136 giữ trường bị bỏ qua, cho xóa trường tùy chọn", () => {
    const patch = { question: null, objective: "", method: null, advisorId: null, unitId: null };
    expect(updateResearchProjectEndpoint.body?.parse(patch)).toEqual(patch);
  });

  it("OpenAPI công bố hai thao tác và lỗi khi đề tài đã gửi", () => {
    const { paths } = buildOpenApiDocument(apiEndpoints);
    const post = paths?.["/api/v1/research-projects"]?.post;
    const patch = paths?.["/api/v1/research-projects/{id}"]?.patch;
    expect(post?.operationId).toBe("API-135");
    expect(post?.responses).toHaveProperty("201");
    expect(post?.responses).toHaveProperty("503");
    expect(patch?.operationId).toBe("API-136");
    expect(patch?.requestBody).toMatchObject({
      content: {
        "application/json": {
          schema: {
            minProperties: 1,
            properties: { title: { maxLength: 255 }, summary: { maxLength: 10_000 } },
          },
        },
      },
    });
    for (const status of ["200", "400", "401", "403", "404", "409", "503"]) {
      expect(patch?.responses).toHaveProperty(status);
    }
  });
});

describe("Từ chối ký tự NUL trong thuyết minh", () => {
  it.each(["title", "summary"])("POST kiểm %s", (field) => {
    expect(
      createResearchProjectEndpoint.body?.safeParse({ ...draft, [field]: "A\u0000B" }).success,
    ).toBe(false);
  });

  it.each(["title", "summary", "question", "objective", "method"])("PATCH kiểm %s", (field) => {
    expect(updateResearchProjectEndpoint.body?.safeParse({ [field]: "A\u0000B" }).success).toBe(
      false,
    );
  });
});

describe("Giới hạn thuyết minh", () => {
  it.each([
    ["title", 255],
    ["summary", 10_000],
    ["question", 10_000],
    ["objective", 10_000],
    ["method", 10_000],
  ] as const)("%s nhận sát biên và từ chối vượt quá %i", (field, limit) => {
    for (const size of [limit - 1, limit, limit + 1]) {
      const body = { [field]: "a".repeat(size) };
      expect(updateResearchProjectEndpoint.body?.safeParse(body).success).toBe(size <= limit);
      if (field === "title" || field === "summary") {
        expect(createResearchProjectEndpoint.body?.safeParse({ ...draft, ...body }).success).toBe(
          size <= limit,
        );
      }
    }
  });
});
