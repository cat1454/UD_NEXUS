import { describe, expect, it, vi } from "vitest";
import { apiRoute } from "@/lib/api/route";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiEndpoints } from "@/lib/api/endpoints";
import { createOrganizerUnitEndpoint, updateOrganizerUnitEndpoint } from "./endpoints";

describe("organizer API contracts", () => {
  it.each([
    {},
    { evidenceUrl: null },
    { status: "APPROVED" },
    { contactUserId: "injected" },
    { reviewedById: "injected" },
    { reviewNote: "injected" },
    { reviewedAt: "injected" },
  ])("rejects invalid PATCH before invoking handler: %j", async (body) => {
    const handler = vi.fn();
    const response = await apiRoute(updateOrganizerUnitEndpoint, handler)(
      new Request("http://localhost/api/v1/organizer/units/018f0000-0000-7000-8000-000000000000", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ unitId: "018f0000-0000-7000-8000-000000000000" }) },
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      errorCode: "VALIDATION_ERROR",
      hint: expect.any(String) as unknown,
    });
    expect(handler).not.toHaveBeenCalled();
  });
  it("publishes unique operation IDs and required evidence", () => {
    const document = buildOpenApiDocument(apiEndpoints);
    expect(document.paths?.["/api/v1/organizer/units"]?.post?.operationId).toBe("API-77");
    expect(document.paths?.["/api/v1/organizer/units"]?.get?.operationId).toBe("API-78-GET");
    expect(document.paths?.["/api/v1/organizer/units/{unitId}"]?.patch?.operationId).toBe(
      "API-78-PATCH",
    );
    expect(createOrganizerUnitEndpoint.body?.safeParse({}).success).toBe(false);
    const ids = apiEndpoints.flatMap((endpoint) =>
      endpoint.operationId === undefined ? [] : [endpoint.operationId],
    );
    expect(new Set(ids).size).toBe(ids.length);
  });
});
