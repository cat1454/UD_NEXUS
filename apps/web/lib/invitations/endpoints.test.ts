import { describe, expect, it } from "vitest";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiEndpoints } from "@/lib/api/endpoints";

describe("T-025 invitation OpenAPI surface", () => {
  it("publishes the implemented invitation routes with unique operation IDs", () => {
    const document = buildOpenApiDocument(apiEndpoints);
    const accept = document.paths?.["/api/v1/invitations/{token}/accept"]?.post;
    expect(accept?.operationId).toBe("API-81");
    expect(accept?.responses?.["200"]).toBeDefined();
    expect(
      document.paths?.["/api/v1/organizer/units/{unitId}/member-invitations"]?.post?.operationId,
    ).toBe("API-79");
    expect(
      document.paths?.["/api/v1/organizer/units/{unitId}/members/{userId}"]?.patch?.operationId,
    ).toBe("API-80-PATCH");
    expect(
      document.paths?.["/api/v1/organizer/units/{unitId}/members/{userId}"]?.delete?.operationId,
    ).toBe("API-80-DELETE");

    expect(document.paths?.["/api/v1/organizer/units/{unitId}/members"]?.get?.operationId).toBe(
      "API-163",
    );
    expect(document.paths?.["/api/v1/invitations/{token}"]?.get?.operationId).toBe("API-166");
    expect(
      document.paths?.["/api/v1/organizer/competitions/{competitionId}/judge-invitations"]?.post
        ?.operationId,
    ).toBe("API-96");
    const operationIds = apiEndpoints.flatMap((endpoint) =>
      endpoint.operationId === undefined ? [] : [endpoint.operationId],
    );
    expect(new Set(operationIds).size).toBe(operationIds.length);
  });
});
