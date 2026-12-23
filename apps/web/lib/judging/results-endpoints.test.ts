import { describe, expect, it, vi } from "vitest";

import { apiRoute } from "@/lib/api/route";

import { saveRoundDraftResultsEndpoint } from "./results-endpoints";

const teamA = "018f0000-0000-7000-8000-000000000201";
const teamB = "018f0000-0000-7000-8000-000000000202";
const payload = {
  results: [
    {
      teamId: teamA,
      outcome: "AWARDED",
      awardTitle: "Giải Sáng tạo",
      publicSummary: "Tóm tắt",
      councilComment: "Nhận xét",
    },
  ],
  tieDecisions: [{ teamIds: [teamA, teamB], orderedTeamIds: [teamA, teamB], reason: "Lý do" }],
};

describe("API-102 text input", () => {
  it.each([undefined, null, "", "  ", 42, "a".repeat(101)])(
    "rejects an invalid award title for AWARDED (case %#)",
    (awardTitle) => {
      const body = { ...payload, results: [{ ...payload.results[0], awardTitle }] };
      expect(saveRoundDraftResultsEndpoint.body?.safeParse(body).success).toBe(false);
    },
  );

  it.each([
    [{ medal: "GOLD" }, true],
    [{ medal: "GOLD", awardTitle: "Giải Nhất" }, true],
    [{ medal: "GOLD", awardTitle: "Giải Nhì" }, false],
    [{ medal: "GOLD", awardTitle: "Quán quân" }, false],
    [{ medal: null, awardTitle: "giải nhất" }, false],
    [{ medal: null, awardTitle: "Giải Khuyến khích" }, true],
    [{ medal: null }, false],
  ])("allows one name per award: %j is valid = %s", (award, valid) => {
    const body = { ...payload, results: [{ teamId: teamA, outcome: "AWARDED", ...award }] };
    expect(saveRoundDraftResultsEndpoint.body?.safeParse(body).success).toBe(valid);
  });

  it.each([42, {}, "a\u0000b", "x".repeat(2001)])(
    "rejects invalid councilReason input (case %#)",
    (councilReason) => {
      expect(
        saveRoundDraftResultsEndpoint.body?.safeParse({ ...payload, councilReason }).success,
      ).toBe(false);
    },
  );

  it("trims councilReason before applying the 2000 character limit", () => {
    const reason = "x".repeat(2000);
    expect(
      saveRoundDraftResultsEndpoint.body?.parse({ ...payload, councilReason: ` ${reason} ` }),
    ).toMatchObject({ councilReason: reason });
  });

  it.each(["awardTitle", "publicSummary", "councilComment", "reason"] as const)(
    "returns 400 for U+0000 in %s before invoking the handler",
    async (field) => {
      const handler = vi.fn(() => Response.json({ ok: true }));
      const route = apiRoute(saveRoundDraftResultsEndpoint, handler);
      const body = {
        ...payload,
        results: [
          { ...payload.results[0], ...(field === "reason" ? {} : { [field]: "a\u0000b" }) },
        ],
        tieDecisions: [
          { ...payload.tieDecisions[0], ...(field === "reason" ? { reason: "a\u0000b" } : {}) },
        ],
      };
      const response = await route(
        new Request("http://localhost/api/v1/organizer/rounds/x/results", {
          method: "PUT",
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ roundId: teamA }) },
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ errorCode: "VALIDATION_ERROR" });
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it("accepts valid Vietnamese text and optional null values", () => {
    expect(saveRoundDraftResultsEndpoint.body?.safeParse(payload).success).toBe(true);
    expect(
      saveRoundDraftResultsEndpoint.body?.safeParse({
        ...payload,
        results: [{ ...payload.results[0], publicSummary: null, councilComment: null }],
      }).success,
    ).toBe(true);
  });
});
