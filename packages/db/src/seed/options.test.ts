import { describe, expect, it } from "vitest";

import { readSeedOptions, SeedConfigError } from "./options";

describe("readSeedOptions", () => {
  it("mặc định không tạo tài khoản mẫu khi chưa đặt SEED_DEMO_ACCOUNTS", () => {
    expect(readSeedOptions({})).toEqual({ includeDemoAccounts: false });
    expect(readSeedOptions({ SEED_DEMO_ACCOUNTS: "" })).toEqual({ includeDemoAccounts: false });
  });

  it("tạo tài khoản mẫu khi SEED_DEMO_ACCOUNTS=true", () => {
    expect(readSeedOptions({ SEED_DEMO_ACCOUNTS: "true" })).toEqual({ includeDemoAccounts: true });
  });

  it("không tạo khi SEED_DEMO_ACCOUNTS=false", () => {
    expect(readSeedOptions({ SEED_DEMO_ACCOUNTS: "false" })).toEqual({
      includeDemoAccounts: false,
    });
  });

  it("từ chối giá trị khác true/false để tránh bật nhầm", () => {
    expect(() => readSeedOptions({ SEED_DEMO_ACCOUNTS: "yes" })).toThrow(SeedConfigError);
    expect(() => readSeedOptions({ SEED_DEMO_ACCOUNTS: "yes" })).toThrow(/true hoặc false/);
  });

  it("từ chối tạo tài khoản mẫu trên production", () => {
    expect(() => readSeedOptions({ SEED_DEMO_ACCOUNTS: "true", NODE_ENV: "production" })).toThrow(
      /production/,
    );
  });

  it("production vẫn seed được danh mục trường khi không bật tài khoản mẫu", () => {
    expect(readSeedOptions({ NODE_ENV: "production" })).toEqual({ includeDemoAccounts: false });
  });
});
