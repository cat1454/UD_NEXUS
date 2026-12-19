import { describe, expect, it } from "vitest";

import {
  averageSelectedScores,
  canEmbedLink,
  initialScoreComments,
  initialScoreDraft,
  parseCriterionScore,
  isScoreComplete,
  serializeScoreDraft,
} from "./score-workspace-model";
import type { JudgeAssignmentDetail } from "./score-workspace-api";

const assignment: JudgeAssignmentDetail = {
  assignmentId: "0194b4d2-8a4f-7b20-9a10-000000000101",
  assignmentStatus: "IN_PROGRESS",
  competitionId: "0194b4d2-8a4f-7b20-9a10-000000000102",
  round: {
    roundId: "0194b4d2-8a4f-7b20-9a10-000000000103",
    name: "Vòng thử nghiệm",
    status: "JUDGING",
    judgingDeadlineAt: null,
  },
  submission: {
    submissionId: "0194b4d2-8a4f-7b20-9a10-000000000104",
    submittedVersionNo: 1,
    submittedAt: "2026-12-19T00:00:00.000Z",
    fields: {},
    links: [],
    files: [],
  },
  rubric: [1, 2, 3].map((number) => ({
    criterionId: `0194b4d2-8a4f-7b20-9a10-00000000010${number}`,
    name: `Tiêu chí ${number}`,
    description: null,
    tieBreakPriority: number,
  })),
  score: {
    scoreId: "0194b4d2-8a4f-7b20-9a10-000000000105",
    status: "DRAFT",
    items: [
      {
        criterionId: "0194b4d2-8a4f-7b20-9a10-000000000101",
        value: 8,
        comment: "Đạt yêu cầu",
      },
    ],
    overallComment: "Cần hoàn thiện thêm",
    average: null,
    lockedAt: null,
  },
};

describe("judge score workspace model", () => {
  it("loads existing score values and criterion comments", () => {
    expect(initialScoreDraft(assignment)).toEqual({
      "0194b4d2-8a4f-7b20-9a10-000000000101": 8,
    });
    expect(initialScoreComments(assignment)).toEqual({
      "0194b4d2-8a4f-7b20-9a10-000000000101": "Đạt yêu cầu",
    });
  });

  it("allows saving a partial draft but requires every criterion before lock", () => {
    const partial = initialScoreDraft(assignment);
    expect(isScoreComplete(assignment, partial)).toBe(false);
    expect(serializeScoreDraft(assignment, partial, {})).toEqual([
      {
        criterionId: "0194b4d2-8a4f-7b20-9a10-000000000101",
        value: 8,
        comment: null,
      },
    ]);
    expect(
      isScoreComplete(assignment, {
        "0194b4d2-8a4f-7b20-9a10-000000000101": 8,
        "0194b4d2-8a4f-7b20-9a10-000000000102": 7,
        "0194b4d2-8a4f-7b20-9a10-000000000103": 9,
      }),
    ).toBe(true);
  });

  it("computes a preview from selected scores only", () => {
    expect(averageSelectedScores({ a: 8, b: 7, c: undefined })).toBe(7.5);
    expect(averageSelectedScores({ a: undefined })).toBeNull();
  });

  it("embeds only public direct HTTPS PDFs", () => {
    const link = {
      linkId: "link",
      fieldKey: "slides",
      url: "https://example.test/project.pdf",
      checkStatus: "PUBLIC_OK" as const,
      failureReason: null,
    };
    expect(canEmbedLink(link)).toBe(true);
    expect(canEmbedLink({ ...link, checkStatus: "PRIVATE" })).toBe(false);
    expect(canEmbedLink({ ...link, url: "https://figma.com/file/123/design" })).toBe(false);
    expect(canEmbedLink({ ...link, url: "http://example.test/project.pdf" })).toBe(false);
  });
});

it("parses decimal scores and rejects extra precision or invalid ranges", () => {
  for (const v of ["8,5", "8.5"]) expect(parseCriterionScore(v)).toBe(8.5);
  for (const v of ["8.55", "0.9", "10.1", "7e0", "8,"]) expect(parseCriterionScore(v)).toBeNaN();
  expect(parseCriterionScore("")).toBeUndefined();
  expect(parseCriterionScore("10,0")).toBe(10);
  expect(averageSelectedScores({ a: 8.1, b: 8.2, c: 8.3, d: 8.3 })).toBe(8.23);
});
