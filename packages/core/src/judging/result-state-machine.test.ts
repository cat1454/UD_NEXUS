import { describe, expect, it } from "vitest";

import {
  transitionCompetitionResult,
  type CompetitionResultTransitionInput,
} from "./result-state-machine";

const resultStatuses = ["STAGED", "PUBLISHED"] as const;
const resultEdges = [
  ["STAGED", "STAGED", "editDraft"],
  ["STAGED", "PUBLISHED", "publish"],
  ["PUBLISHED", "PUBLISHED", "postChoice"],
] as const;
const resultActions = ["editDraft", "publish", "postChoice"] as const;
const validFacts = {
  requirementsMet: true,
  outcome: "ELIMINATED",
  currentPostChoice: "NONE",
  newPostChoice: "POST_TO_FEED",
} as const;

describe("CompetitionResult FSM — Tab 1 §1.4.5", () => {
  for (const from of resultStatuses) {
    for (const to of resultStatuses) {
      const edge = resultEdges.find(([source, target]) => source === from && target === to);
      it(`${from} → ${to}: ${edge ? "allowed" : "forbidden"}`, () => {
        if (edge) {
          expect(
            transitionCompetitionResult({
              currentStatus: from,
              targetStatus: to,
              action: edge[2],
              ...validFacts,
            }),
          ).toBe(to);
        } else {
          for (const action of resultActions) {
            expect(() =>
              transitionCompetitionResult({
                currentStatus: from,
                targetStatus: to,
                action,
                ...validFacts,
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

  it.each(resultEdges)("rejects missing actor/business guard for %s → %s", (from, to, action) => {
    expect(() =>
      transitionCompetitionResult({
        currentStatus: from,
        targetStatus: to,
        action,
        ...validFacts,
        requirementsMet: false,
      }),
    ).toThrowError(
      expect.objectContaining({ errorCode: "CONFLICT", statusCode: 409, hint: "Tải lại dữ liệu." }),
    );
  });

  it.each(resultEdges)(
    "rejects wrong action for valid pair %s → %s",
    (from, to, expectedAction) => {
      for (const action of resultActions) {
        if (action === expectedAction) continue;
        expect(() =>
          transitionCompetitionResult({
            currentStatus: from,
            targetStatus: to,
            action,
            ...validFacts,
          }),
        ).toThrowError(expect.objectContaining({ errorCode: "CONFLICT" }));
      }
    },
  );

  it.each(["AWARDED", "ADVANCED"] as const)("rejects post-choice for %s outcome", (outcome) => {
    expect(() =>
      transitionCompetitionResult({
        currentStatus: "PUBLISHED",
        targetStatus: "PUBLISHED",
        action: "postChoice",
        ...validFacts,
        outcome,
      }),
    ).toThrowError(expect.objectContaining({ errorCode: "CONFLICT" }));
  });

  it.each(["POST_TO_FEED", "ARCHIVE_PRIVATE"] as const)(
    "rejects a second choice after %s",
    (currentPostChoice) => {
      expect(() =>
        transitionCompetitionResult({
          currentStatus: "PUBLISHED",
          targetStatus: "PUBLISHED",
          action: "postChoice",
          ...validFacts,
          currentPostChoice,
        }),
      ).toThrowError(expect.objectContaining({ errorCode: "CONFLICT" }));
    },
  );

  it("allows either post-choice for an eliminated team", () => {
    for (const newPostChoice of ["POST_TO_FEED", "ARCHIVE_PRIVATE"] as const) {
      expect(
        transitionCompetitionResult({
          currentStatus: "PUBLISHED",
          targetStatus: "PUBLISHED",
          action: "postChoice",
          ...validFacts,
          newPostChoice,
        }),
      ).toBe("PUBLISHED");
    }
  });

  it("rejects malformed runtime choice", () => {
    const malformed = {
      currentStatus: "PUBLISHED",
      targetStatus: "PUBLISHED",
      action: "postChoice",
      ...validFacts,
      newPostChoice: "NONE",
    };
    expect(() =>
      transitionCompetitionResult(malformed as unknown as CompetitionResultTransitionInput),
    ).toThrowError(expect.objectContaining({ errorCode: "VALIDATION_ERROR", statusCode: 400 }));
  });
});
