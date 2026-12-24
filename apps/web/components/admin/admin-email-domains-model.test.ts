import { describe, expect, it } from "vitest";

import {
  DOMAIN_ACTIVE_FILTERS,
  INACTIVE_DOMAIN_NOTE,
  accountTypeText,
  buildDomainsUrl,
  disableDomainConsequence,
  domainCountUrl,
  domainsEmptyCopy,
  providerText,
  staffDomainConsequence,
  withDomainCounts,
} from "./admin-email-domains-model";

const NO_FILTER = {
  keyword: "",
  universityId: "",
  isActive: "",
  accountType: "",
  provider: "",
} as const;

describe("bộ lọc tên miền", () => {
  it("chip trạng thái theo thứ tự Đang bật, Đã tắt, Tất cả", () => {
    expect(DOMAIN_ACTIVE_FILTERS.map((f) => f.label)).toEqual(["Đang bật", "Đã tắt", "Tất cả"]);
  });

  it("chỉ gửi tham số có giá trị", () => {
    expect(buildDomainsUrl({ ...NO_FILTER, page: 1 })).toBe(
      "/api/v1/admin/email-domains?page=1&size=100",
    );
    expect(
      buildDomainsUrl({
        ...NO_FILTER,
        page: 2,
        isActive: "false",
        provider: "GOOGLE",
        keyword: " dut ",
      }),
    ).toBe(
      "/api/v1/admin/email-domains?page=2&size=100&provider=GOOGLE&isActive=false&keyword=dut",
    );
  });

  it("câu trống nói đúng lý do", () => {
    expect(domainsEmptyCopy(NO_FILTER).title).toBe("Chưa có tên miền nào");
    expect(domainsEmptyCopy({ ...NO_FILTER, keyword: "abc" }).title).toBe(
      'Không có tên miền khớp "abc"',
    );
    expect(domainsEmptyCopy({ ...NO_FILTER, isActive: "false" }).title).toBe(
      "Không có tên miền khớp bộ lọc",
    );
  });
});

describe("nhãn thường", () => {
  it("không dùng chữ kỹ thuật", () => {
    expect(accountTypeText("STUDENT")).toBe("Sinh viên");
    expect(accountTypeText("STAFF")).toBe("Cán bộ, giảng viên");
    expect(providerText("MICROSOFT")).toBe("Microsoft 365");
    expect(providerText("GOOGLE")).toBe("Google Workspace");
  });

  it("câu hậu quả khi tắt nêu đúng điều máy chủ làm", () => {
    const text = disableDomainConsequence({
      domain: "sv1.dut.udn.vn",
      accountType: "STUDENT",
      university: { name: "Trường ĐH Bách khoa" },
    });
    expect(text).toContain("@sv1.dut.udn.vn");
    expect(text).toContain("sinh viên Trường ĐH Bách khoa");
    expect(text).toContain("cho tới khi bạn bật lại");
    expect(text).toContain("không ai bị đăng xuất");
    expect(text).not.toMatch(/OIDC|OTP/);
  });

  it("câu hậu quả khi dùng cho giảng viên nói rõ email tự cấp vai trò", () => {
    const text = staffDomainConsequence("dut.udn.vn");
    expect(text).toContain("@dut.udn.vn");
    expect(text).toContain("tự thành giảng viên");
  });
});

describe("số đếm tên miền đang bật / đã tắt", () => {
  it("chỉ hỏi một dòng cho mỗi trạng thái", () => {
    expect(domainCountUrl("true")).toBe("/api/v1/admin/email-domains?page=1&size=1&isActive=true");
    expect(domainCountUrl("false")).toBe(
      "/api/v1/admin/email-domains?page=1&size=1&isActive=false",
    );
  });

  it("gắn số vào chip, chip Tất cả và số chưa biết thì không có số", () => {
    expect(withDomainCounts({ active: 12, inactive: null }).map((o) => o.count)).toEqual([
      12,
      undefined,
      undefined,
    ]);
    expect(withDomainCounts({ active: 0, inactive: 3 }).map((o) => o.count)).toEqual([
      0,
      3,
      undefined,
    ]);
  });

  it("dòng giải thích cho tên miền đã tắt không có chữ kỹ thuật", () => {
    expect(INACTIVE_DOMAIN_NOTE).not.toMatch(/OIDC|OTP|isActive/);
  });
});
