import { describe, expect, it } from "vitest";

import { transitionCompetition, type CompetitionTransitionInput } from "./state-machine";

const competitionStatuses = [
  "DRAFT",
  "PUBLISHED",
  "JUDGING",
  "RESULTS_STAGED",
  "RESULTS_PUBLISHED",
  "ARCHIVED",
] as const;
const competitionEdges = [
  ["DRAFT", "PUBLISHED", "publish"],
  ["PUBLISHED", "JUDGING", "openJudging"],
  ["JUDGING", "RESULTS_STAGED", "stageResults"],
  ["RESULTS_STAGED", "RESULTS_PUBLISHED", "publishResults"],
  ["RESULTS_PUBLISHED", "ARCHIVED", "archive"],
] as const;
const competitionActions = [
  "publish",
  "openJudging",
  "stageResults",
  "publishResults",
  "archive",
] as const;

describe("Competition FSM — Tab 1 §1.4.2", () => {
  for (const from of competitionStatuses) {
    for (const to of competitionStatuses) {
      const edge = competitionEdges.find(([source, target]) => source === from && target === to);
      it(`${from} → ${to}: ${edge ? "allowed" : "forbidden"}`, () => {
        if (edge) {
          expect(
            transitionCompetition({
              currentStatus: from,
              targetStatus: to,
              action: edge[2],
              requirementsMet: true,
            }),
          ).toBe(to);
        } else {
          for (const action of competitionActions) {
            expect(() =>
              transitionCompetition({
                currentStatus: from,
                targetStatus: to,
                action,
                requirementsMet: true,
              }),
            ).toThrowError(
              expect.objectContaining({
                errorCode: "CONFLICT",
                statusCode: 409,
                hint: "Tải lại dữ liệu.",
              }),
            );
          }
        }
      });
    }
  }

  it.each(competitionEdges)("rejects missing guard for %s → %s", (from, to, action) => {
    for (const requirementsMet of [false, undefined]) {
      expect(() =>
        transitionCompetition({ currentStatus: from, targetStatus: to, action, requirementsMet }),
      ).toThrowError(
        expect.objectContaining({
          errorCode: "CONFLICT",
          statusCode: 409,
          hint: "Tải lại dữ liệu.",
        }),
      );
    }
  });

  it.each(competitionEdges)(
    "rejects wrong action for valid pair %s → %s",
    (from, to, expectedAction) => {
      for (const action of competitionActions) {
        if (action === expectedAction) continue;
        expect(() =>
          transitionCompetition({
            currentStatus: from,
            targetStatus: to,
            action,
            requirementsMet: true,
          }),
        ).toThrowError(expect.objectContaining({ errorCode: "CONFLICT" }));
      }
    },
  );

  it("rejects invalid runtime status", () => {
    const malformed = {
      currentStatus: "UNKNOWN",
      targetStatus: "PUBLISHED",
      action: "publish",
      requirementsMet: true,
    };
    expect(() =>
      transitionCompetition(malformed as unknown as CompetitionTransitionInput),
    ).toThrowError(expect.objectContaining({ errorCode: "VALIDATION_ERROR", statusCode: 400 }));
  });
});
