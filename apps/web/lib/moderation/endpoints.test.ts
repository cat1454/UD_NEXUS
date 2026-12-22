import { describe, expect, it } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";

import {
  listModerationAppealsEndpoint,
  listModerationReportsEndpoint,
  resolveModerationReportEndpoint,
} from "./endpoints";

describe("moderation endpoint contracts", () => {
  it("validates report queue filters and the violation-only note/sanction inputs", () => {
    expect(
      listModerationReportsEndpoint.query?.safeParse({ page: "1", size: "20", status: "OPEN" })
        .success,
    ).toBe(true);
    expect(listModerationReportsEndpoint.query?.safeParse({ status: "UNKNOWN" }).success).toBe(
      false,
    );
    expect(resolveModerationReportEndpoint.body?.safeParse({ verdict: "DISMISS" }).success).toBe(
      true,
    );
    expect(
      resolveModerationReportEndpoint.body?.safeParse({
        verdict: "DISMISS",
        sanctionLevel: "WARNING",
      }).success,
    ).toBe(false);
    expect(
      resolveModerationReportEndpoint.body?.safeParse({
        verdict: "VIOLATION",
        sanctionLevel: "WARNING",
      }).success,
    ).toBe(false);
    expect(
      resolveModerationReportEndpoint.body?.safeParse({
        verdict: "VIOLATION",
        sanctionLevel: "WARNING",
        note: "Kết luận vi phạm.",
      }).success,
    ).toBe(true);
  });

  it("publishes API-123/125/126 in OpenAPI with the documented operations", () => {
    const document = buildOpenApiDocument(apiEndpoints);
    expect(document.paths?.[listModerationReportsEndpoint.path]?.get?.operationId).toBe("API-123");
    expect(document.paths?.[resolveModerationReportEndpoint.path]?.post?.operationId).toBe(
      "API-125",
    );
    expect(document.paths?.[listModerationAppealsEndpoint.path]?.get?.operationId).toBe(
      "API-126-GET",
    );
    expect(document.paths?.["/api/v1/moderation/appeals/{appealId}"]?.patch?.operationId).toBe(
      "API-126-PATCH",
    );
  });
});
