import { afterEach, expect, it, vi } from "vitest";
import { register } from "../../instrumentation";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("requires an OTP key of at least 32 chars at production startup", () => {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("OTP_HMAC_SECRET", " ");
  vi.spyOn(console, "error").mockImplementation(() => {});
  const exit = vi.spyOn(process, "exit").mockImplementation(() => {
    throw new Error("exit");
  });
  expect(register).toThrow("exit");
  expect(exit).toHaveBeenCalledTimes(1);
  vi.stubEnv("OTP_HMAC_SECRET", "too-short-secret");
  expect(register).toThrow("exit");
  expect(exit).toHaveBeenCalledTimes(2);
  vi.stubEnv("NEXT_PHASE", "phase-production-build");
  expect(register).not.toThrow();
  vi.stubEnv("NEXT_PHASE", "");
  vi.stubEnv("OTP_HMAC_SECRET", "s".repeat(32));
  expect(register).not.toThrow();
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("OTP_HMAC_SECRET", undefined);
  expect(register).not.toThrow();
});
