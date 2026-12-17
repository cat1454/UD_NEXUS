import { expect, it, vi } from "vitest";

it("writes structured diagnostics without private error messages", async () => {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const { consoleLogger } = await import("./logger");
    consoleLogger.error("Delivery failed", new Error("private@example.test"));
    const line: unknown = spy.mock.calls[0]?.[0];
    expect(String(line)).not.toContain("private@example.test");
    expect(JSON.parse(String(line))).toMatchObject({
      service: "worker",
      level: "error",
      msg: "Delivery failed",
    });
  } finally {
    spy.mockRestore();
  }
});
