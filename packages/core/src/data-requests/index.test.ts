import { describe, expect, it } from "vitest";

import {
  ACCOUNT_DELETION_CONFIRM_TEXT,
  dataExportExpiresAt,
  dataExportLinkExpiresAt,
  isDeletionConfirmed,
} from "./index";

const NOW = new Date("2026-12-30T00:00:00Z");

describe("hạn tệp xuất và đường dẫn tải", () => {
  it("tệp lưu đúng 7 ngày", () => {
    expect(dataExportExpiresAt(NOW).toISOString()).toBe("2027-01-06T00:00:00.000Z");
  });

  it("đường dẫn sống 24 giờ nhưng không vượt hạn lưu tệp", () => {
    const expiresAt = dataExportExpiresAt(NOW);
    expect(dataExportLinkExpiresAt(NOW, expiresAt).toISOString()).toBe("2026-12-31T00:00:00.000Z");
    const lastHour = new Date("2027-01-05T23:00:00Z");
    expect(dataExportLinkExpiresAt(lastHour, expiresAt)).toEqual(expiresAt);
  });
});

describe("cụm từ xác nhận xóa tài khoản", () => {
  it("nhận cả dấu tổ hợp và khoảng trắng thừa ở hai đầu", () => {
    expect(isDeletionConfirmed(ACCOUNT_DELETION_CONFIRM_TEXT)).toBe(true);
    expect(isDeletionConfirmed(` ${ACCOUNT_DELETION_CONFIRM_TEXT.normalize("NFD")} `)).toBe(true);
  });

  it.each([undefined, "", "xóa tài khoản", "XOA TAI KHOAN"])("từ chối %s", (text) => {
    expect(isDeletionConfirmed(text)).toBe(false);
  });
});
