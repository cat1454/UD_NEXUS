import { afterEach, expect, it, vi } from "vitest";
import { register } from "../../instrumentation";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("requires a nonblank OTP key at production startup", () => {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("OTP_HMAC_SECRET", " ");
  vi.spyOn(console, "error").mockImplementation(() => {});
  const exit = vi.spyOn(process, "exit").mockImplementation(() => {
    throw new Error("exit");
  });
  expect(register).toThrow("exit");
  expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  vi.stubEnv("OTP_HMAC_SECRET", "test-only");
  expect(register).not.toThrow();
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("OTP_HMAC_SECRET", undefined);
  expect(register).not.toThrow();
});
