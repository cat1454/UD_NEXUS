import { describe, expect, it } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { createCompetitionBodySchema, updateCompetitionScalarBodySchema } from "./endpoints";

const validBody = {
  unitId: "019b0000-0000-7000-8000-000000000001",
  template: "HACKATHON_48H",
  title: "UD Hackathon 2027",
  slug: "ud-hackathon-2027",
  field: "AI & Data",
  registrationDeadline: "2027-01-01T12:00:00.000Z",
  teamSizeMin: 2,
  teamSizeMax: 5,
  minUniversities: 2,
  rounds: [
    {
      name: "Vòng 1",
      opensAt: "2027-01-02T12:00:00.000Z",
      deadlineAt: "2027-01-03T12:00:00.000Z",
      judgingDeadlineAt: null,
    },
  ],
  rubric: [
    { name: "Tác động", description: null, priority: 1 },
    { name: "Khả thi", description: null, priority: 2 },
    { name: "Sáng tạo", description: null, priority: 3 },
  ],
  dropPrompt: "Tìm đồng đội để xây dựng sản phẩm.",
  dropQuestions: ["Bạn có thế mạnh gì?"],
};

describe("API-82/83 endpoint contracts", () => {
  it("accepts only the 20:00 Vietnam main session", () => {
    expect(
      createCompetitionBodySchema.safeParse({
        ...validBody,
        dropSchedule: [{ startsAt: "2027-01-02T13:00:00Z" }],
      }).success,
    ).toBe(true);
    expect(
      createCompetitionBodySchema.safeParse({
        ...validBody,
        dropSchedule: [{ startsAt: "2027-01-02T20:05:00+07:00" }],
      }).success,
    ).toBe(false);
  });
  it("accepts explicit template configuration with no schedule", () => {
    expect(createCompetitionBodySchema.safeParse(validBody).success).toBe(true);
    expect(
      createCompetitionBodySchema.safeParse({
        ...validBody,
        registrationDeadline: "2027-01-01T19:00:00+07:00",
        dropSchedule: [{ startsAt: "2027-01-02T20:00:00+07:00" }],
      }).success,
    ).toBe(true);
  });

  it("rejects invalid team limits, unordered rounds, and discontinuous rubric priorities", () => {
    expect(createCompetitionBodySchema.safeParse({ ...validBody, teamSizeMin: 6 }).success).toBe(
      false,
    );
    expect(
      createCompetitionBodySchema.safeParse({
        ...validBody,
        rounds: [{ ...validBody.rounds[0]!, opensAt: "2027-01-04T00:00:00.000Z" }],
      }).success,
    ).toBe(false);
    expect(
      createCompetitionBodySchema.safeParse({
        ...validBody,
        rubric: validBody.rubric.map((item) => ({ ...item, priority: item.priority + 1 })),
      }).success,
    ).toBe(false);
    expect(
      createCompetitionBodySchema.safeParse({
        ...validBody,
        dropSchedule: [
          { startsAt: "2027-01-04T12:00:00.000Z" },
          { startsAt: "2027-01-03T12:00:00.000Z" },
        ],
      }).success,
    ).toBe(false);
  });

  it("publishes API-82 and API-83 in OpenAPI", () => {
    const doc = buildOpenApiDocument(apiEndpoints);
    expect(doc.paths?.["/api/v1/organizer/competitions"]).toMatchObject({
      get: { operationId: "API-82" },
      post: { operationId: "API-83" },
    });
    expect(doc.paths?.["/api/v1/organizer/competitions/{competitionId}"]).toMatchObject({
      get: { operationId: "API-164" },
      patch: { operationId: "API-84" },
      delete: { operationId: "API-85-delete" },
    });
    expect(doc.paths?.["/api/v1/organizer/competitions/{competitionId}/publish"]).toMatchObject({
      post: { operationId: "API-85-publish" },
    });
    expect(doc.paths?.["/api/v1/organizer/competitions/{competitionId}/archive"]).toMatchObject({
      post: { operationId: "API-85-archive" },
    });
    expect(
      doc.paths?.["/api/v1/organizer/competitions/{competitionId}/rules-file"]?.put?.requestBody,
    ).toMatchObject({
      required: true,
      content: {
        "multipart/form-data": {
          schema: {
            properties: { file: { type: "string", format: "binary" } },
          },
        },
      },
    });
    expect(doc.paths?.["/api/v1/organizer/competitions/{competitionId}/banner"]).toMatchObject({
      put: { operationId: "API-179" },
      delete: { operationId: "API-180" },
    });
    expect(doc.paths?.["/api/v1/competitions/{slug}/banner"]).toMatchObject({
      get: { operationId: "API-181" },
    });
    expect(doc.paths?.["/api/v1/organizer/rounds/{roundId}"]).toMatchObject({
      delete: { operationId: "API-154" },
    });
    const conflictResponse: unknown =
      doc.paths?.["/api/v1/organizer/competitions/{competitionId}"]?.patch?.responses?.["409"];
    if (
      typeof conflictResponse !== "object" ||
      conflictResponse === null ||
      !("description" in conflictResponse) ||
      typeof conflictResponse.description !== "string"
    ) {
      throw new Error("API-84 must document a 409 response description");
    }
    expect(conflictResponse.description).toContain("RESOURCE_IN_USE");
  });

  it("supports partial updates and validates collections", () => {
    expect(updateCompetitionScalarBodySchema.safeParse({ title: "Renamed" }).success).toBe(true);
    expect(updateCompetitionScalarBodySchema.safeParse({ field: null }).success).toBe(true);
    expect(updateCompetitionScalarBodySchema.safeParse({}).success).toBe(false);
    expect(
      updateCompetitionScalarBodySchema.safeParse({
        dropQuestions: [],
        dropSchedule: [],
      }).success,
    ).toBe(true);
    expect(updateCompetitionScalarBodySchema.safeParse({ rubric: validBody.rubric }).success).toBe(
      true,
    );
    expect(
      updateCompetitionScalarBodySchema.safeParse({
        dropSchedule: [{ startsAt: "2027-01-02T20:05:00+07:00" }],
      }).success,
    ).toBe(false);
    expect(
      updateCompetitionScalarBodySchema.safeParse({ rounds: [], rubric: [], dropQuestions: [] })
        .success,
    ).toBe(false);
    expect(updateCompetitionScalarBodySchema.safeParse({ rounds: [] }).success).toBe(false);
    expect(updateCompetitionScalarBodySchema.safeParse({ rubric: [] }).success).toBe(false);
    expect(updateCompetitionScalarBodySchema.safeParse({ dropQuestions: null }).success).toBe(
      false,
    );
    expect(
      createCompetitionBodySchema.safeParse({
        ...validBody,
        minUniversities: 1,
        prizeStructure: "Giải Nhất: 30.000.000đ + Cúp",
        eligibilitySummary: "Không bắt buộc liên trường",
      }).success,
    ).toBe(true);
    const { minUniversities: _omitted, ...bodyWithoutMinUniversities } = validBody;
    const defaulted = createCompetitionBodySchema.safeParse(bodyWithoutMinUniversities);
    expect(defaulted.success).toBe(true);
    if (defaulted.success) {
      expect(defaulted.data.minUniversities).toBe(1);
    }
    const explicitInterSchool = createCompetitionBodySchema.safeParse({
      ...validBody,
      minUniversities: 2,
    });
    expect(explicitInterSchool.success).toBe(true);
    if (explicitInterSchool.success) {
      expect(explicitInterSchool.data.minUniversities).toBe(2);
    }
    expect(
      updateCompetitionScalarBodySchema.safeParse({
        prizeStructure: null,
        eligibilitySummary: "Yêu cầu mới",
      }).success,
    ).toBe(true);
    expect(
      updateCompetitionScalarBodySchema.safeParse({
        rounds: [
          { ...validBody.rounds[0]!, id: "019b0000-0000-7000-8000-000000000002" },
          { ...validBody.rounds[0]!, id: "019b0000-0000-7000-8000-000000000002" },
        ],
      }).success,
    ).toBe(false);
  });
});
