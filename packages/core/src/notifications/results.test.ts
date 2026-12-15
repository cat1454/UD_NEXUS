import { describe, expect, it } from "vitest";

import { buildResultsPublishedEvent } from "./results";

const ROUND = "01940000-0000-7000-8000-000000000001";
const TEAM = "01940000-0000-7000-8000-000000000002";
const USER = "01940000-0000-7000-8000-000000000003";

describe("buildResultsPublishedEvent", () => {
  it("dựng NOTIFY nhóm RESULTS, khóa theo vòng và đội, không nêu kết quả", () => {
    const event = buildResultsPublishedEvent({
      roundId: ROUND,
      teamId: TEAM,
      roundName: "Chung kết",
      recipientIds: [USER],
    });

    expect(event.eventType).toBe("NOTIFY");
    expect(event.idempotencyKey).toBe(`notify:results-published:${ROUND}:${TEAM}`);
    expect(event.idempotencyKey.length).toBeLessThanOrEqual(100);
    expect(event.payload.eventGroup).toBe("RESULTS");
    expect(event.payload.linkPath).toBe(`/teams/${TEAM}/results`);
    expect(JSON.stringify(event.payload)).not.toMatch(/AWARDED|ELIMINATED|ADVANCED|đạt giải/i);
  });
});
