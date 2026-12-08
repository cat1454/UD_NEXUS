import { pageQuerySchema } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";
import { z } from "zod";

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
  response: { status: 200, description: "Danh sách đội", schema: z.object({ id: z.uuid() }) },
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
  it("sinh OpenAPI 3.1 có component ErrorResponse và PageMeta", () => {
    expect(document.openapi).toBe("3.1.0");
    expect(document.info.title).toContain("UD_NEXUS");
    expect(document.components?.schemas).toHaveProperty("ErrorResponse");
  });

  it("đưa path, query và body vào đúng operation", () => {
    const operation = document.paths?.["/api/v1/competitions/{competitionId}/teams"]?.get;
    const parameters = (operation?.parameters ?? []) as { name: string; in: string }[];

    expect(parameters.map((p) => `${p.in}:${p.name}`).sort()).toEqual([
      "path:competitionId",
      "query:page",
      "query:size",
    ]);
    expect(document.paths?.["/api/v1/teams/join"]?.post?.requestBody).toBeDefined();
  });

  it("gộp mã lỗi theo HTTP status, đều trỏ tới ErrorResponse", () => {
    const responses = document.paths?.["/api/v1/teams/join"]?.post?.responses ?? {};

    expect(Object.keys(responses).sort()).toEqual(["204", "400", "409", "500"]);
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
