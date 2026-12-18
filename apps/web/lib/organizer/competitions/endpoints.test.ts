import { describe, expect, it } from "vitest";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiEndpoints } from "@/lib/api/endpoints";

describe("organizer competition API contracts", () => {
  it("publishes API-82, API-83 and API-84 in the shared OpenAPI contract", () => {
    const endpoints = apiEndpoints.filter((endpoint) => typeof endpoint.operationId === "string" && ["API-82", "API-83", "API-84", "API-88"].includes(endpoint.operationId));
    expect(endpoints.map((endpoint) => endpoint.operationId)).toEqual(["API-82", "API-83", "API-84", "API-88"]);
    const document = buildOpenApiDocument(apiEndpoints);
    expect(document.paths?.["/api/v1/organizer/competitions"]).toBeDefined();
    expect(document.paths?.["/api/v1/organizer/competitions/{competitionId}"]).toBeDefined();
    expect(document.paths?.["/api/v1/organizer/competitions/{competitionId}/drop-sessions"]).toBeDefined();
  });
});
