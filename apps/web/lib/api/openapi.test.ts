import { cursorQuerySchema, pageQuerySchema, paginatedSchema, queryArray } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  fixSubmissionLinkEndpoint,
  preflightSubmissionEndpoint,
  submitSubmissionEndpoint,
} from "@/lib/submissions/endpoints";
import {
  deleteSubmissionFileEndpoint,
  downloadSubmissionFileEndpoint,
  uploadSubmissionFileEndpoint,
} from "@/lib/submissions/file-endpoints";
import { exportCompetitionReportEndpoint } from "@/lib/exports/report-endpoints";

import { defineEndpoint } from "./endpoint";
import { buildOpenApiDocument } from "./openapi";

const ERROR_REF = { $ref: "#/components/schemas/ErrorResponse" };

const listTeams = defineEndpoint({
  method: "get",
  path: "/api/v1/competitions/{competitionId}/teams",
  summary: "Danh sách đội",
  tags: ["Đội"],
  params: z.object({ competitionId: z.uuid() }),
  query: pageQuerySchema,
  response: {
    status: 200,
    description: "Danh sách đội",
    schema: paginatedSchema(z.object({ id: z.uuid() })),
  },
  errors: ["NOT_FOUND", "FORBIDDEN"],
});

const joinTeam = defineEndpoint({
  method: "post",
  path: "/api/v1/teams/join",
  summary: "Gia nhập đội",
  tags: ["Đội"],
  body: z.object({ code: z.string() }),
  response: { status: 204, description: "Đã gia nhập" },
  errors: ["INVITE_CODE_INVALID", "TEAM_FULL"],
});

const getDocument = defineEndpoint({
  method: "get",
  path: "/api/v1/openapi.json",
  summary: "Tài liệu",
  tags: ["Hệ thống"],
  response: { status: 200, description: "OK" },
});

const document = buildOpenApiDocument([listTeams, joinTeam, getDocument]);

describe("buildOpenApiDocument", () => {
  it("xuất API-34 và API-35 cùng hai header bắt buộc cho API-35", () => {
    const submissionDoc = buildOpenApiDocument([
      preflightSubmissionEndpoint,
      submitSubmissionEndpoint,
    ]);
    const preflight = submissionDoc.paths?.[preflightSubmissionEndpoint.path]?.post;
    expect(preflight?.operationId).toBe("API-34");
    expect(preflight?.responses?.["200"]).toHaveProperty(
      ["content", "application/json", "schema", "properties", "checkedVersion", "type"],
      "integer",
    );
    const submit = submissionDoc.paths?.[submitSubmissionEndpoint.path]?.post;
    expect(submit?.operationId).toBe("API-35");
    const header = parametersOf(submissionDoc, submitSubmissionEndpoint.path, "post").find(
      ({ name }) => name === "Idempotency-Key",
    );
    expect(header).toMatchObject({ in: "header", required: true, schema: { format: "uuid" } });
    const versionHeader = parametersOf(submissionDoc, submitSubmissionEndpoint.path, "post").find(
      ({ name }) => name === "X-Submission-Version",
    );
    expect(versionHeader).toMatchObject({ in: "header", required: true });
    expect(submit?.responses?.["409"]).toHaveProperty(
      "description",
      expect.stringContaining("DEADLINE_PASSED"),
    );
  });
  it("mô tả API-37 multipart, API-38 tải tệp nhị phân và xóa 204", () => {
    const files = buildOpenApiDocument([
      uploadSubmissionFileEndpoint,
      downloadSubmissionFileEndpoint,
      deleteSubmissionFileEndpoint,
    ]);
    const upload = files.paths?.[uploadSubmissionFileEndpoint.path]?.post;
    expect(upload?.requestBody).toHaveProperty(
      ["content", "multipart/form-data", "schema", "properties", "file", "format"],
      "binary",
    );
    const file = files.paths?.[downloadSubmissionFileEndpoint.path];
    expect(file?.get?.responses?.["200"]).toHaveProperty(
      ["content", "application/pdf", "schema", "format"],
      "binary",
    );
    expect(file?.get?.responses?.["200"]).toHaveProperty(["headers", "Content-Disposition"]);
    expect(file?.get?.responses?.["200"]).toHaveProperty(["headers", "X-Content-Type-Options"]);
    expect(file?.delete?.responses?.["204"]).not.toHaveProperty("content");
  });

  it("mô tả API-107 là tệp Excel nhị phân có roundId và Content-Disposition", () => {
    const spec = buildOpenApiDocument([exportCompetitionReportEndpoint]);
    const operation = spec.paths?.[exportCompetitionReportEndpoint.path]?.get;
    expect(operation?.operationId).toBe("API-107");
    expect(operation?.responses?.["200"]).toHaveProperty(
      [
        "content",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "schema",
        "format",
      ],
      "binary",
    );
    expect(operation?.responses?.["200"]).toHaveProperty(["headers", "Content-Disposition"]);
    expect(operation?.responses?.["200"]).toHaveProperty(["headers", "X-Content-Type-Options"]);
    const parameters = (operation?.parameters ?? []) as { name: string; in: string }[];
    expect(parameters.find(({ name }) => name === "roundId")).toMatchObject({
      name: "roundId",
      in: "query",
      required: true,
      schema: { format: "uuid" },
    });
  });

  it("sinh OpenAPI 3.1 có component ErrorResponse và PageMeta", () => {
    expect(document.openapi).toBe("3.1.0");
    expect(document.info.title).toContain("UD_NEXUS");
    expect(document.components?.schemas).toHaveProperty("ErrorResponse");
    expect(document.components?.schemas).toHaveProperty("PageMeta");
  });

  it("xuất API-36 với đúng đường dẫn, body chỉ chứa url và lỗi hết hạn", () => {
    const spec = buildOpenApiDocument([fixSubmissionLinkEndpoint]);
    const operation = spec.paths?.[fixSubmissionLinkEndpoint.path]?.put;
    expect(operation?.operationId).toBe("API-36");
    expect(operation?.requestBody).toMatchObject({
      required: true,
      content: {
        "application/json": {
          schema: { required: ["url"], additionalProperties: false },
        },
      },
    });
    expect(operation?.responses?.["409"]).toHaveProperty(
      "description",
      expect.stringContaining("LINK_FIX_WINDOW_CLOSED"),
    );
  });

  it("đưa path, query và body vào đúng operation", () => {
    const operation = document.paths?.["/api/v1/competitions/{competitionId}/teams"]?.get;
    const parameters = (operation?.parameters ?? []) as { name: string; in: string }[];

    expect(parameters.map((p) => `${p.in}:${p.name}`).sort()).toEqual([
      "header:X-Correlation-Id",
      "path:competitionId",
      "query:page",
      "query:size",
    ]);
    expect(document.paths?.["/api/v1/teams/join"]?.post?.requestBody).toBeDefined();
  });

  it("gộp mã lỗi theo HTTP status, đều trỏ tới ErrorResponse", () => {
    const responses = document.paths?.["/api/v1/teams/join"]?.post?.responses ?? {};

    expect(Object.keys(responses).sort()).toEqual(["204", "400", "409", "413", "500"]);
    const conflict = responses["409"] as {
      description: string;
      content: Record<string, { schema: unknown }>;
    };
    expect(conflict.description).toContain("INVITE_CODE_INVALID");
    expect(conflict.description).toContain("TEAM_FULL");
    expect(conflict.content["application/json"]?.schema).toEqual(ERROR_REF);
  });

  it("chỉ thêm 400 VALIDATION_ERROR khi operation có dữ liệu vào", () => {
    const responses = document.paths?.["/api/v1/openapi.json"]?.get?.responses ?? {};
    expect(Object.keys(responses).sort()).toEqual(["200", "500"]);
  });

  it("từ chối khai báo trùng method và path", () => {
    expect(() => buildOpenApiDocument([getDocument, getDocument])).toThrow(/trùng/);
  });
});

type Parameter = { name: string; in: string; required?: boolean; schema: Record<string, unknown> };

function parametersOf(doc: typeof document, path: string, method: "get" | "post"): Parameter[] {
  return (doc.paths?.[path]?.[method]?.parameters ?? []) as Parameter[];
}

describe("buildOpenApiDocument: tham số truy vấn", () => {
  it("page và size là số nguyên có biên, không phải anyOf number|string", () => {
    const params = parametersOf(document, "/api/v1/competitions/{competitionId}/teams", "get");
    const page = params.find((p) => p.name === "page")?.schema;
    const size = params.find((p) => p.name === "size")?.schema;

    expect(page).toMatchObject({ type: "integer", minimum: 1, maximum: 10_000, default: 1 });
    expect(size).toMatchObject({ type: "integer", minimum: 1, maximum: 100, default: 20 });
    expect(page).not.toHaveProperty("anyOf");
    expect(size).not.toHaveProperty("anyOf");
  });

  it("size của phân trang con trỏ cũng là số nguyên có biên", () => {
    const doc = buildOpenApiDocument([
      defineEndpoint({
        method: "get",
        path: "/api/v1/channels/{channelId}/messages",
        summary: "Tin nhắn",
        tags: ["Thử"],
        params: z.object({ channelId: z.uuid() }),
        query: cursorQuerySchema,
        response: { status: 200, description: "OK" },
      }),
    ]);
    const size = parametersOf(doc, "/api/v1/channels/{channelId}/messages", "get").find(
      (p) => p.name === "size",
    )?.schema;
    expect(size).toMatchObject({ type: "integer", minimum: 1, maximum: 100 });
  });

  it("queryArray hiện là mảng trong tài liệu", () => {
    const doc = buildOpenApiDocument([
      defineEndpoint({
        method: "get",
        path: "/api/v1/items",
        summary: "Lọc",
        tags: ["Thử"],
        query: z.object({ tag: queryArray(z.string()).optional() }),
        response: { status: 200, description: "OK" },
      }),
    ]);
    const tag = parametersOf(doc, "/api/v1/items", "get").find((p) => p.name === "tag")?.schema;
    expect(tag).toMatchObject({ type: "array", items: { type: "string" } });
    expect(tag).not.toHaveProperty("anyOf");
  });

  it("operation không có params/query chỉ có header X-Correlation-Id", () => {
    const params = parametersOf(document, "/api/v1/openapi.json", "get");
    expect(params.map((p) => `${p.in}:${p.name}`)).toEqual(["header:X-Correlation-Id"]);
  });
});

describe("buildOpenApiDocument: requestBody", () => {
  it("body bắt buộc thì requestBody.required = true", () => {
    expect(document.paths?.["/api/v1/teams/join"]?.post?.requestBody).toMatchObject({
      required: true,
    });
  });

  it("body tùy chọn thì requestBody.required = false", () => {
    const doc = buildOpenApiDocument([
      defineEndpoint({
        method: "post",
        path: "/api/v1/reminders",
        summary: "Nhắc hạn",
        tags: ["Thử"],
        body: z.object({ note: z.string() }).optional(),
        response: { status: 202, description: "OK" },
      }),
    ]);
    expect(doc.paths?.["/api/v1/reminders"]?.post?.requestBody).toMatchObject({ required: false });
  });
});

describe("buildOpenApiDocument: chặn khai báo sai", () => {
  const base = {
    summary: "Thử",
    tags: ["Thử"],
    response: { status: 200, description: "OK" },
  } as const;

  it("tham số trên path khác lược đồ params", () => {
    expect(() =>
      buildOpenApiDocument([
        defineEndpoint({
          ...base,
          method: "get",
          path: "/api/v1/teams/{teamId}",
          params: z.object({ id: z.uuid() }),
        }),
      ]),
    ).toThrow(/teamId/);
  });

  it("path có tham số nhưng thiếu params", () => {
    expect(() =>
      buildOpenApiDocument([
        defineEndpoint({ ...base, method: "get", path: "/api/v1/teams/{teamId}" }),
      ]),
    ).toThrow(/teamId/);
  });

  it("trùng operationId", () => {
    expect(() =>
      buildOpenApiDocument([
        defineEndpoint({ ...base, method: "get", path: "/api/v1/a", operationId: "API-01" }),
        defineEndpoint({ ...base, method: "get", path: "/api/v1/b", operationId: "API-01" }),
      ]),
    ).toThrow(/API-01/);
  });
});

describe("buildOpenApiDocument: X-Correlation-Id (API-132, N13)", () => {
  const operations = [
    document.paths?.["/api/v1/competitions/{competitionId}/teams"]?.get,
    document.paths?.["/api/v1/teams/join"]?.post,
    document.paths?.["/api/v1/openapi.json"]?.get,
  ];

  it("mọi operation khai header X-Correlation-Id tùy chọn", () => {
    for (const operation of operations) {
      const header = ((operation?.parameters ?? []) as Parameter[]).find(
        (p) => p.in === "header" && p.name === "X-Correlation-Id",
      );
      expect(header).toBeDefined();
      expect(header?.required).not.toBe(true);
    }
  });

  it("mọi response, kể cả lỗi, khai header X-Correlation-Id", () => {
    for (const operation of operations) {
      const responses = Object.values(operation?.responses ?? {}) as {
        headers?: Record<string, unknown>;
      }[];
      expect(responses.length).toBeGreaterThan(0);
      for (const response of responses) {
        expect(response.headers).toHaveProperty("X-Correlation-Id");
      }
    }
  });
});
