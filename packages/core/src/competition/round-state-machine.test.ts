import { describe, expect, it } from "vitest";

import { ROUND_STATUSES, transitionRound, type RoundTransitionInput } from "./round-state-machine";

const edges = [
  ["UPCOMING", "OPEN"],
  ["OPEN", "CLOSED"],
  ["CLOSED", "JUDGING"],
  ["JUDGING", "DONE"],
] as const;

describe("round state machine", () => {
  it.each(edges)("allows %s -> %s when persisted requirements are met", (from, to) => {
    expect(transitionRound({ currentStatus: from, targetStatus: to, requirementsMet: true })).toBe(
      to,
    );
  });

  it.each(ROUND_STATUSES)("rejects every invalid outgoing edge from %s", (from) => {
    for (const to of ROUND_STATUSES) {
      const valid = edges.some(([source, target]) => source === from && target === to);
      if (valid) continue;
      expect(() =>
        transitionRound({ currentStatus: from, targetStatus: to, requirementsMet: true }),
      ).toThrowError(expect.objectContaining({ errorCode: "CONFLICT", statusCode: 409 }));
    }
  });

  it.each(edges)("rejects %s -> %s when persisted requirements are false", (from, to) => {
    expect(() =>
      transitionRound({ currentStatus: from, targetStatus: to, requirementsMet: false }),
    ).toThrowError(expect.objectContaining({ errorCode: "CONFLICT", statusCode: 409 }));
  });

  it("rejects malformed runtime input", () => {
    const malformed = {
      currentStatus: "UNKNOWN",
      targetStatus: "OPEN",
      requirementsMet: true,
    };
    expect(() => transitionRound(malformed as unknown as RoundTransitionInput)).toThrowError(
      expect.objectContaining({ errorCode: "VALIDATION_ERROR", statusCode: 400 }),
    );
  });
});
