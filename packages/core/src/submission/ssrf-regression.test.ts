// T-112: các URL và địa chỉ thường dùng để vượt bộ lọc SSRF phải bị chặn trước khi mở kết nối.
import { describe, expect, it } from "vitest";

import { isBlockedSsrfIp } from "./ip-range";
import { validateSubmissionLinkUrl } from "./link-check";

describe("validateSubmissionLinkUrl: thủ thuật đánh lừa tên miền", () => {
  it.each([
    "https://drive.google.com@127.0.0.1/",
    "https://drive.google.com%40evil.example/",
    "https://drive.google.com:443@evil.example/",
    "https://drive.google.com:8443/x",
    "https://drive.google.com./x",
    "https://drive.google.com.evil.example/",
    "https://evil.example/drive.google.com",
    "https://evildrive.google.com/",
    "https://drive.google.com\\@evil.example/",
    "https://2130706433/",
    "https://0x7f.0.0.1/",
    "https://[::1]/",
    "https://[::ffff:7f00:1]/",
    "https://169.254.169.254/latest/meta-data",
    "http://drive.google.com/",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "https://drive.google.com/%0d%0aHost:evil",
  ])("chặn %s", (raw) => {
    expect(validateSubmissionLinkUrl(raw).ok).toBe(false);
  });
});

describe("isBlockedSsrfIp: địa chỉ nội bộ ở mọi dạng", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.31.255.255",
    "192.168.0.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "::",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:a9fe:a9fe",
    "64:ff9b::7f00:1",
    "fd00::1",
    "fe80::1",
    "2002:7f00:1::1",
    "fe80::1%eth0",
    "127.1",
    "",
  ])("chặn %s", (ip) => {
    expect(isBlockedSsrfIp(ip)).toBe(true);
  });

  it("cho địa chỉ công cộng", () => {
    expect(isBlockedSsrfIp("142.250.4.100")).toBe(false);
    expect(isBlockedSsrfIp("2607:f8b0:4005:80a::200e")).toBe(false);
  });
});
