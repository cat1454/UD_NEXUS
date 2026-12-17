import { it, expect } from "vitest";
import { assignDropAliases } from "./alias";

it("T-112: alias output is independent of private fields on the source row", () => {
  const subject = {
    axis: "TECH_DATA" as const,
    userId: "private-42",
    email: "student@example.org",
    fullName: "Private Person",
  };
  const projection = assignDropAliases([{ axis: subject.axis }], 41n, "room");
  expect(assignDropAliases([subject], 41n, "room")).toEqual(projection);
  const other = { ...subject, userId: "other", email: "other@example.org" };
  expect(assignDropAliases([other], 41n, "room")).toEqual(projection);
  expect(JSON.stringify(projection)).not.toMatch(/private|@example/i);
});
