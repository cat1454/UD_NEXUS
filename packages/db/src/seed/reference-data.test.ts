import { describe, expect, it } from "vitest";

import rawSeed from "../../../../docs/design/data/email-domains-seed.json" with { type: "json" };

import { parseReferenceData, REFERENCE_DATA, SeedDataError } from "./reference-data";

const validInput = {
  universities: [
    { code: "DUT", name: "Trường Đại học Bách khoa", is_active: true },
    { code: "VKU", name: "Trường Đại học Việt - Hàn", is_active: true },
  ],
  email_domains: [
    {
      university_code: "DUT",
      domain: "sv1.dut.udn.vn",
      account_type: "STUDENT",
      provider: "MICROSOFT",
      is_active: true,
    },
    {
      university_code: "VKU",
      domain: "vku.udn.vn",
      account_type: "STUDENT",
      provider: "GOOGLE",
      is_active: true,
    },
  ],
};

function withDomain(patch: Record<string, unknown>) {
  return { ...validInput, email_domains: [{ ...validInput.email_domains[0], ...patch }] };
}

describe("parseReferenceData", () => {
  it("đọc đúng trường và tên miền từ dữ liệu hợp lệ", () => {
    const data = parseReferenceData(validInput);

    expect(data.universities.map((u) => u.code)).toEqual(["DUT", "VKU"]);
    expect(data.emailDomains[0]).toEqual({
      universityCode: "DUT",
      domain: "sv1.dut.udn.vn",
      accountType: "STUDENT",
      provider: "MICROSOFT",
      isActive: true,
    });
  });

  it("chấp nhận tệp seed thật của T-005 (9 trường, mỗi trường có tên miền sinh viên)", () => {
    const data = parseReferenceData(rawSeed);

    expect(data.universities).toHaveLength(9);
    for (const university of data.universities) {
      const studentDomains = data.emailDomains.filter(
        (d) => d.universityCode === university.code && d.accountType === "STUDENT",
      );
      expect(studentDomains.length, university.code).toBeGreaterThan(0);
    }
    expect(REFERENCE_DATA).toEqual(data);
  });

  it("từ chối mã trường không viết hoa", () => {
    const input = { ...validInput, universities: [{ code: "dut", name: "X", is_active: true }] };

    expect(() => parseReferenceData(input)).toThrow(SeedDataError);
    expect(() => parseReferenceData(input)).toThrow(/viết hoa/);
  });

  it("từ chối mã trường trùng nhau", () => {
    const first = validInput.universities[0];
    const input = { ...validInput, universities: [first, first] };

    expect(() => parseReferenceData(input)).toThrow(/trùng/);
  });

  it("từ chối tên miền có chữ hoa", () => {
    expect(() => parseReferenceData(withDomain({ domain: "SV1.dut.udn.vn" }))).toThrow(
      /chữ thường/,
    );
  });

  it("từ chối tên miền trùng nhau", () => {
    const domain = validInput.email_domains[0];
    const input = { ...validInput, email_domains: [domain, domain] };

    expect(() => parseReferenceData(input)).toThrow(/trùng/);
  });

  it("từ chối tên miền gắn với mã trường không có trong danh mục", () => {
    expect(() => parseReferenceData(withDomain({ university_code: "XYZ" }))).toThrow(/XYZ/);
  });

  it("từ chối account_type ngoài STUDENT/STAFF (không có MIXED)", () => {
    expect(() => parseReferenceData(withDomain({ account_type: "MIXED" }))).toThrow(/account_type/);
  });

  it("từ chối provider ngoài GOOGLE/MICROSOFT", () => {
    expect(() => parseReferenceData(withDomain({ provider: "GITHUB" }))).toThrow(/provider/);
  });

  it("từ chối dữ liệu không có mảng universities", () => {
    expect(() => parseReferenceData({ email_domains: [] })).toThrow(/universities/);
  });
});
