import { describe, expect, it } from "vitest";

import {
  ACCOUNT_STATUSES,
  DEMO_ACCOUNTS,
  SYSTEM_ROLES,
  VERIFICATION_STATUSES,
  verifiedAddress,
} from "./demo-accounts";
import { REFERENCE_DATA } from "./reference-data";

const activeDomains = REFERENCE_DATA.emailDomains.filter((d) => d.isActive);
const domainOf = (address: string) => address.slice(address.indexOf("@") + 1);

describe("DEMO_ACCOUNTS", () => {
  it("có ít nhất một tài khoản cho mỗi vai trò hệ thống STUDENT, STAFF, ADMIN", () => {
    const roles = new Set(DEMO_ACCOUNTS.map((a) => a.systemRole));

    expect([...roles].sort()).toEqual([...SYSTEM_ROLES].sort());
  });

  it("có tài khoản STAFF dành cho BTC, Giám khảo và Cố vấn (vai trò theo phạm vi, gắn ở T-016/T-023)", () => {
    const staffPersonas = DEMO_ACCOUNTS.filter((a) => a.systemRole === "STAFF").map(
      (a) => a.persona,
    );

    expect(staffPersonas).toEqual(expect.arrayContaining(["BTC", "JUDGE", "MENTOR"]));
  });

  it("phủ đủ trạng thái xác minh và trạng thái tài khoản để kiểm thử QT1", () => {
    expect(new Set(DEMO_ACCOUNTS.map((a) => a.verificationStatus))).toEqual(
      new Set(VERIFICATION_STATUSES),
    );
    expect(new Set(DEMO_ACCOUNTS.map((a) => a.accountStatus))).toEqual(new Set(ACCOUNT_STATUSES));
  });

  it("không trùng key, email, email trường hay provider_subject", () => {
    const unique = (values: readonly (string | undefined)[]) => {
      const present = values.filter((v): v is string => v !== undefined);
      return new Set(present).size === present.length;
    };

    expect(unique(DEMO_ACCOUNTS.map((a) => a.key))).toBe(true);
    expect(unique(DEMO_ACCOUNTS.map((a) => a.email))).toBe(true);
    expect(unique(DEMO_ACCOUNTS.map((a) => a.schoolEmail))).toBe(true);
    expect(unique(DEMO_ACCOUNTS.map((a) => a.providerSubject))).toBe(true);
  });

  it("email và email trường đều viết thường", () => {
    for (const account of DEMO_ACCOUNTS) {
      expect(account.email).toBe(account.email.toLowerCase());
      if (account.schoolEmail) expect(account.schoolEmail).toBe(account.schoolEmail.toLowerCase());
    }
  });

  it("DOMAIN_VERIFIED chỉ khi địa chỉ đã xác minh thuộc tên miền đang kích hoạt của đúng trường (QT1)", () => {
    for (const account of DEMO_ACCOUNTS.filter((a) => a.verificationStatus === "DOMAIN_VERIFIED")) {
      const rule = activeDomains.find((d) => d.domain === domainOf(verifiedAddress(account)));

      expect(rule, account.key).toBeDefined();
      expect(rule?.universityCode, account.key).toBe(account.universityCode);
    }
  });

  it("tài khoản STAFF không được tự nâng quyền từ hộp thư: phải MANUALLY_VERIFIED (Q7)", () => {
    for (const account of DEMO_ACCOUNTS.filter((a) => a.systemRole === "STAFF")) {
      expect(account.verificationStatus, account.key).toBe("MANUALLY_VERIFIED");
    }
  });

  it("MANUALLY_VERIFIED có người xác minh là Admin trong danh sách", () => {
    const admins = new Set(DEMO_ACCOUNTS.filter((a) => a.systemRole === "ADMIN").map((a) => a.key));

    for (const account of DEMO_ACCOUNTS.filter(
      (a) => a.verificationStatus === "MANUALLY_VERIFIED",
    )) {
      expect(account.verifiedByKey, account.key).toBeDefined();
      expect(admins.has(account.verifiedByKey ?? ""), account.key).toBe(true);
    }
  });

  it("tài khoản UNVERIFIED là luồng dự phòng U02: đã khai báo Trường và MSSV", () => {
    const unverified = DEMO_ACCOUNTS.filter((a) => a.verificationStatus === "UNVERIFIED");

    expect(unverified.length).toBeGreaterThan(0);
    for (const account of unverified) {
      expect(account.universityCode, account.key).toBeDefined();
      expect(account.studentCode, account.key).toBeDefined();
      expect(account.verifiedByKey, account.key).toBeUndefined();
    }
  });

  it("mã trường của mọi tài khoản có trong danh mục ĐHĐN", () => {
    const codes = new Set(REFERENCE_DATA.universities.map((u) => u.code));

    for (const account of DEMO_ACCOUNTS) {
      if (account.universityCode) expect(codes.has(account.universityCode), account.key).toBe(true);
    }
  });

  it("email cá nhân dùng tên miền dành riêng cho ví dụ, không trỏ tới hộp thư thật", () => {
    const schoolDomains = new Set(REFERENCE_DATA.emailDomains.map((d) => d.domain));

    for (const account of DEMO_ACCOUNTS) {
      const domain = domainOf(account.email);
      expect(schoolDomains.has(domain) || domain === "example.com", account.key).toBe(true);
    }
  });
});
