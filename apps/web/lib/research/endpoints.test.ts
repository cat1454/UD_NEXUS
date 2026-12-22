import { describe, expect, it } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";

import {
  advisorDecisionEndpoint,
  createCompetitionDraftEndpoint,
  createResearchProjectEndpoint,
  createTeamResearchDraftEndpoint,
  listResearchAdvisorsEndpoint,
  listResearchUnitsEndpoint,
  submitResearchProjectEndpoint,
  unitDecisionEndpoint,
  updateResearchProjectEndpoint,
} from "./endpoints";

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

describe("R03, R04 · hợp đồng gửi thuyết minh, GVHD xác nhận và tra cứu (T-155)", () => {
  it.each([
    {},
    { accept: "true" },
    { accept: false },
    { accept: false, reason: null },
    { accept: false, reason: "" },
    { accept: false, reason: "   \t\n " },
    { accept: false, reason: "A\u0000B" },
    { accept: false, reason: "a".repeat(2_001) },
    { accept: true, reason: "A\u0000B" },
    { accept: true, reason: "a".repeat(2_001) },
    { accept: true, extra: 1 },
  ])("API-140 từ chối %j", (body) => {
    expect(advisorDecisionEndpoint.body?.safeParse(body).success).toBe(false);
  });

  it.each([
    { accept: true },
    { accept: true, reason: null },
    { accept: true, reason: "" },
    { accept: true, reason: "Đồng ý hướng dẫn" },
    { accept: false, reason: "Cần bổ sung dữ liệu" },
    { accept: false, reason: "a".repeat(2_000) },
  ])("API-140 chấp nhận %j", (body) => {
    expect(advisorDecisionEndpoint.body?.safeParse(body).success).toBe(true);
  });

  it("API-139 không khai báo body và yêu cầu UUID ở params", () => {
    expect(submitResearchProjectEndpoint.body).toBeUndefined();
    expect(submitResearchProjectEndpoint.params?.safeParse({ id: "not-a-uuid" }).success).toBe(
      false,
    );
    expect(
      submitResearchProjectEndpoint.params?.safeParse({
        id: "01940000-0000-7000-8000-000000000001",
      }).success,
    ).toBe(true);
  });

  it("API-156 & API-157 kiểm tra query hợp lệ và từ chối ký tự NUL/vượt giới hạn", () => {
    expect(listResearchUnitsEndpoint.query?.parse({})).toEqual({ page: 1, size: 20 });
    expect(listResearchUnitsEndpoint.query?.safeParse({ keyword: "a\u0000b" }).success).toBe(false);
    expect(listResearchUnitsEndpoint.query?.safeParse({ keyword: "a".repeat(121) }).success).toBe(
      false,
    );
    expect(listResearchUnitsEndpoint.query?.safeParse({ universityId: "bad" }).success).toBe(false);
    expect(listResearchUnitsEndpoint.query?.safeParse({ size: "101" }).success).toBe(false);

    expect(listResearchAdvisorsEndpoint.query?.parse({})).toEqual({ page: 1, size: 20 });
    expect(listResearchAdvisorsEndpoint.query?.safeParse({ q: "a\u0000b" }).success).toBe(false);
    expect(listResearchAdvisorsEndpoint.query?.safeParse({ q: "a".repeat(121) }).success).toBe(
      false,
    );
    expect(listResearchAdvisorsEndpoint.query?.safeParse({ universityId: "bad" }).success).toBe(
      false,
    );
    expect(listResearchAdvisorsEndpoint.query?.safeParse({ page: "0" }).success).toBe(false);
    expect(listResearchAdvisorsEndpoint.query?.safeParse({ size: 101 }).success).toBe(false);
  });

  it("OpenAPI công bố đủ API-139, API-140, API-156, API-157 và không lộ PII ở API-157", () => {
    const { paths } = buildOpenApiDocument(apiEndpoints);
    const submit = paths?.["/api/v1/research-projects/{id}/submit"]?.post;
    const decision = paths?.["/api/v1/research-projects/{id}/advisor-decision"]?.post;
    const units = paths?.["/api/v1/research-projects/units"]?.get;
    const advisors = paths?.["/api/v1/research-projects/advisors"]?.get;

    expect(submit?.operationId).toBe("API-139");
    expect(submit?.requestBody).toBeUndefined();
    for (const status of ["200", "400", "401", "403", "404", "409", "503"]) {
      expect(submit?.responses).toHaveProperty(status);
    }

    expect(decision?.operationId).toBe("API-140");
    expect(decision?.requestBody).toBeDefined();
    for (const status of ["200", "400", "401", "403", "404", "409", "503"]) {
      expect(decision?.responses).toHaveProperty(status);
    }

    expect(units?.operationId).toBe("API-156");
    for (const status of ["200", "400", "401", "403"]) {
      expect(units?.responses).toHaveProperty(status);
    }

    expect(advisors?.operationId).toBe("API-157");
    for (const status of ["200", "400", "401", "403"]) {
      expect(advisors?.responses).toHaveProperty(status);
    }
    expect(JSON.stringify(advisors?.responses?.["200"])).not.toContain("email");
  });
});

describe("R09 · hợp đồng chuyển đề tài sang dự án thi (T-161)", () => {
  const competitionId = "01940000-0000-7000-8000-000000000001";

  it.each([{}, { competitionId: "abc" }, { competitionId: null }, { competitionId, name: "Đội" }])(
    "API-146 từ chối %j",
    (body) => {
      expect(createCompetitionDraftEndpoint.body?.safeParse(body).success).toBe(false);
    },
  );

  it("OpenAPI công bố API-146 với 201 tạo mới và 200 gửi lại", () => {
    const { paths } = buildOpenApiDocument(apiEndpoints);
    const post = paths?.["/api/v1/research-projects/{id}/competition-drafts"]?.post;
    expect(post?.operationId).toBe("API-146");
    for (const status of ["200", "201", "400", "401", "403", "404", "409", "503"]) {
      expect(post?.responses).toHaveProperty(status);
    }
  });
});

describe("R05 · hợp đồng duyệt tại đơn vị (T-156)", () => {
  it.each([
    {},
    { approve: "true" },
    { approve: false },
    { approve: false, reason: null },
    { approve: false, reason: " \t\n " },
    { approve: false, reason: "a".repeat(2_001) },
    { approve: true, reason: "A\u0000B" },
    { approve: true, actorId: "x" },
  ])("API-141 từ chối thân sai định dạng (ca %#)", (body) => {
    expect(unitDecisionEndpoint.body?.safeParse(body).success).toBe(false);
  });

  it.each([{ approve: true }, { approve: true, reason: "" }, { approve: false, reason: "Thiếu" }])(
    "API-141 nhận %j",
    (body) => {
      expect(unitDecisionEndpoint.body?.safeParse(body).success).toBe(true);
    },
  );

  it("OpenAPI công bố API-141 với đủ mã lỗi", () => {
    const { paths } = buildOpenApiDocument(apiEndpoints);
    const post = paths?.["/api/v1/research-projects/{id}/unit-decision"]?.post;
    expect(post?.operationId).toBe("API-141");
    for (const status of ["200", "400", "401", "403", "404", "409", "503"]) {
      expect(post?.responses).toHaveProperty(status);
    }
  });
});

describe("R10 · hợp đồng chuyển dự án thi sang đề cương (T-162)", () => {
  it.each([
    null,
    { projectSummary: null },
    { projectSummary: 1 },
    { projectSummary: "A\u0000B" },
    { projectSummary: "a".repeat(10_001) },
    { projectSummary: "Tóm tắt", title: "Tên khác" },
  ])("API-147 từ chối thân sai định dạng (ca %#)", (body) => {
    expect(createTeamResearchDraftEndpoint.body?.safeParse(body).success).toBe(false);
  });

  it.each([undefined, {}, { projectSummary: "Tóm tắt" }])("API-147 nhận %j", (body) => {
    expect(createTeamResearchDraftEndpoint.body?.safeParse(body).success).toBe(true);
  });

  it("OpenAPI công bố API-147 với 201 tạo mới, 200 gửi lại và body tùy chọn", () => {
    const { paths } = buildOpenApiDocument(apiEndpoints);
    const post = paths?.["/api/v1/teams/{teamId}/research-draft"]?.post;
    expect(post?.operationId).toBe("API-147");
    expect(post?.requestBody).not.toMatchObject({ required: true });
    for (const status of ["200", "201", "400", "401", "403", "404", "409", "503"]) {
      expect(post?.responses).toHaveProperty(status);
    }
  });
});
