import { describe, expect, it } from "vitest";

import {
  calculateN11Metrics,
  competitionSetupDuration,
  systemSetupDuration,
} from "./n11-statistics";

describe("N11 statistics", () => {
  it("returns precise ratios and an unbounded report density, with null for empty samples", () => {
    const result = calculateN11Metrics({
      dropToTeam: { numerator: 2, denominator: 3 },
      firstSubmitValid: { numerator: 0, denominator: 0 },
      reports: { reportCount: 4, messageCount: 2 },
      universities: [
        { universityId: "uni-a", universityName: "A", numerator: 1, denominator: 2 },
        { universityId: "uni-b", universityName: "B", numerator: 0, denominator: 0 },
      ],
      dataQuality: {
        firstSubmitLegacyUnknown: 2,
        firstSubmitUnobservable: 1,
        dropTeamsExcludedMissingSource: 3,
      },
    });
    expect(result.dropToTeamRate.value).toBe(2 / 3);
    expect(result.firstSubmitValidRate.value).toBeNull();
    expect(result.reportsPer1000Messages).toEqual({ reportCount: 4, messageCount: 2, value: 2000 });
    expect(result.interSchoolRateByUniversity.map((item) => item.value)).toEqual([0.5, null]);
  });

  it("distinguishes an unpublished competition from a missing publish audit", () => {
    const createdAt = new Date("2026-12-20T00:00:00Z");
    expect(
      competitionSetupDuration({ createdAt, status: "DRAFT", firstPublishedAt: null }),
    ).toEqual({
      status: "NOT_PUBLISHED",
      valueHours: null,
    });
    expect(
      competitionSetupDuration({ createdAt, status: "PUBLISHED", firstPublishedAt: null }),
    ).toEqual({
      status: "AUDIT_MISSING",
      valueHours: null,
    });
    expect(
      competitionSetupDuration({
        createdAt,
        status: "PUBLISHED",
        firstPublishedAt: new Date("2026-12-21T12:00:00Z"),
      }),
    ).toEqual({ status: "MEASURED", valueHours: 36 });
  });

  it("uses the arithmetic mean and reports drafts and published competitions missing audit", () => {
    const createdAt = new Date("2026-12-20T00:00:00Z");
    expect(
      systemSetupDuration([
        { createdAt, status: "PUBLISHED", firstPublishedAt: new Date("2026-12-20T12:00:00Z") },
        { createdAt, status: "ARCHIVED", firstPublishedAt: new Date("2026-12-21T12:00:00Z") },
        { createdAt, status: "DRAFT", firstPublishedAt: null },
        { createdAt, status: "PUBLISHED", firstPublishedAt: null },
      ]),
    ).toEqual({ meanHours: 24, sampleSize: 2, draftCount: 1, publishedAuditMissingCount: 1 });
  });
});
