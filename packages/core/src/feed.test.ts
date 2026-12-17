import { expect, it } from "vitest";
import { feedDay, excerpt, checkFeedText, assertFeedWriter } from "./feed";
it("resets at midnight Vietnam", () => {
  const end = feedDay(new Date("2026-12-14T16:59:59.999Z")).end;
  expect(end.toISOString()).toBe("2026-12-14T17:00:00.000Z");
  expect(feedDay(end).start).toEqual(end);
});
it.each(["a", "💡🌸", "x".repeat(300)])("never returns full text", (s) =>
  expect(excerpt(s)).not.toContain(s),
);
it.each(["a@example.com", "0905123456", "https://example.com"])("filters %s", (s) =>
  expect(() => checkFeedText(s)).toThrow(),
);
it("expires at the boundary", () => {
  const u = { accountStatus: "ANON_RESTRICTED", anonRestrictedUntil: new Date(10) };
  expect(() => assertFeedWriter(u, new Date(9))).toThrow();
  assertFeedWriter(u, new Date(10));
});
