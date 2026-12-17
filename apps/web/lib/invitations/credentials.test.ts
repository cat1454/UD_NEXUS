import { describe, expect, it } from "vitest";
import { createUuidV7 } from "./credentials";

describe("invitation credentials", () => {
  it("creates a UUIDv7 whose timestamp identifies the supplied creation time", () => {
    const uuid = createUuidV7(new Date("2026-12-15T12:00:00.000Z"));
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(uuid.replaceAll("-", "").slice(0, 12)).toBe("01a27992e600");
  });
});
