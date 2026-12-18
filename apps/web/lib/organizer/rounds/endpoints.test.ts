import { expect, it } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";

import { updateOrganizerRoundStatusEndpoint } from "./endpoints";

it("registers API-87 at the status route with forward-only round states", () => {
  const body = updateOrganizerRoundStatusEndpoint.body;
  if (body === undefined) throw new Error("API-87 body schema is required");
  expect(apiEndpoints.filter(({ operationId }) => operationId === "API-87")).toEqual([
    updateOrganizerRoundStatusEndpoint,
  ]);
  expect(
    buildOpenApiDocument(apiEndpoints).paths?.[
      "/api/v1/organizer/rounds/{roundId}/status"
    ]?.patch,
  ).toBeDefined();
  expect(body.safeParse({ status: "DONE" }).success).toBe(true);
  expect(body.safeParse({ status: "UPCOMING" }).success).toBe(false);
});
