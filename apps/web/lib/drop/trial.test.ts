import { it, expect } from "vitest";
import { trialEndpoint } from "./trial-endpoint";
it.each([-1, 601, 0.5, "1", null])("rejects invalid delay %s", (startsInSeconds) =>
  expect(trialEndpoint.body?.safeParse({ isTrial: true, startsInSeconds }).success).toBe(false),
);
it.each([0, 1, 599, 600])("accepts %i", (startsInSeconds) =>
  expect(trialEndpoint.body?.safeParse({ isTrial: true, startsInSeconds }).success).toBe(true),
);
it.each([{}, { isTrial: false }, { isTrial: "true" }, { isTrial: true, prompt: "   " }])(
  "rejects %j",
  (body) => expect(trialEndpoint.body?.safeParse(body).success).toBe(false),
);
