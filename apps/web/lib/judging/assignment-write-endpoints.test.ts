import { describe, expect, it } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";

import {
  createJudgeAssignmentsEndpoint,
  replaceJudgeAssignmentEndpoint,
  unlockJudgeScoreEndpoint,
} from "./assignment-write-endpoints";

const submissionId = "018f0000-0000-7000-8000-000000000201";
const firstJudgeId = "018f0000-0000-7000-8000-000000000202";
const secondJudgeId = "018f0000-0000-7000-8000-000000000203";

describe("T-062 assignment write contracts", () => {
  it("accepts AUTO submission requests with no judge IDs and MANUAL additions", () => {
    expect(
      createJudgeAssignmentsEndpoint.body?.safeParse({
        mode: "AUTO",
        assignments: [{ submissionId, judgeIds: [] }],
      }).success,
    ).toBe(true);
    expect(
      createJudgeAssignmentsEndpoint.body?.safeParse({
        mode: "MANUAL",
        assignments: [{ submissionId, judgeIds: [firstJudgeId, secondJudgeId] }],
      }).success,
    ).toBe(true);
  });

  it("rejects AUTO judge IDs, empty MANUAL rows, duplicates, and empty unlock reasons", () => {
    expect(
      createJudgeAssignmentsEndpoint.body?.safeParse({
        mode: "AUTO",
        assignments: [{ submissionId, judgeIds: [firstJudgeId] }],
      }).success,
    ).toBe(false);
    expect(
      createJudgeAssignmentsEndpoint.body?.safeParse({
        mode: "MANUAL",
        assignments: [{ submissionId, judgeIds: [] }],
      }).success,
    ).toBe(false);
    expect(
      createJudgeAssignmentsEndpoint.body?.safeParse({
        mode: "MANUAL",
        assignments: [{ submissionId, judgeIds: [firstJudgeId, firstJudgeId] }],
      }).success,
    ).toBe(false);
    expect(unlockJudgeScoreEndpoint.body?.safeParse({ reason: "  " }).success).toBe(false);
  });

  it("registers API-98, API-99, API-100, and API-165 with the intended HTTP methods", () => {
    expect(apiEndpoints).toEqual(
      expect.arrayContaining([
        createJudgeAssignmentsEndpoint,
        replaceJudgeAssignmentEndpoint,
        unlockJudgeScoreEndpoint,
      ]),
    );
    const paths = buildOpenApiDocument(apiEndpoints).paths;
    expect(paths?.["/api/v1/organizer/rounds/{roundId}/judge-assignments"]).toHaveProperty("get");
    expect(paths?.["/api/v1/organizer/rounds/{roundId}/judge-assignments"]).toHaveProperty("post");
    expect(paths?.["/api/v1/organizer/judge-assignments/{assignmentId}/replace"]).toHaveProperty(
      "post",
    );
    expect(paths?.["/api/v1/organizer/scores/{scoreId}/unlock"]).toHaveProperty("post");
  });
});
