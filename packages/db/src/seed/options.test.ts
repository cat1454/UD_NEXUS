import { describe, expect, it } from "vitest";

import { readSeedOptions, SeedConfigError } from "./options";

const OFF = { includeDemoAccounts: false, includeDemoCompetitions: false };

describe("readSeedOptions", () => {
  it("mặc định không tạo tài khoản mẫu khi chưa đặt SEED_DEMO_ACCOUNTS", () => {
    expect(readSeedOptions({})).toEqual(OFF);
    expect(readSeedOptions({ SEED_DEMO_ACCOUNTS: "" })).toEqual(OFF);
  });

  it("tạo tài khoản mẫu khi SEED_DEMO_ACCOUNTS=true", () => {
    expect(readSeedOptions({ SEED_DEMO_ACCOUNTS: "true" })).toEqual({
      includeDemoAccounts: true,
      includeDemoCompetitions: false,
    });
  });

  it("không tạo khi SEED_DEMO_ACCOUNTS=false", () => {
    expect(readSeedOptions({ SEED_DEMO_ACCOUNTS: "false" })).toEqual(OFF);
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
    expect(readSeedOptions({ NODE_ENV: "production" })).toEqual(OFF);
  });

  it("tạo cuộc thi mẫu khi bật cả SEED_DEMO_ACCOUNTS và SEED_DEMO_COMPETITIONS", () => {
    expect(readSeedOptions({ SEED_DEMO_ACCOUNTS: "true", SEED_DEMO_COMPETITIONS: "true" })).toEqual(
      { includeDemoAccounts: true, includeDemoCompetitions: true },
    );
  });

  it("từ chối cuộc thi mẫu khi chưa bật tài khoản mẫu", () => {
    expect(() => readSeedOptions({ SEED_DEMO_COMPETITIONS: "true" })).toThrow(/SEED_DEMO_ACCOUNTS/);
  });

  it("từ chối cuộc thi mẫu trên production và giá trị khác true/false", () => {
    expect(() =>
      readSeedOptions({ SEED_DEMO_COMPETITIONS: "true", NODE_ENV: "production" }),
    ).toThrow(/production/);
    expect(() => readSeedOptions({ SEED_DEMO_COMPETITIONS: "1" })).toThrow(/true hoặc false/);
  });
});
