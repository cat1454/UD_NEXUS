import { describe, expect, it, vi } from "vitest";

import {
  SUBMISSION_LINK_CHECK_STATUSES as CONST_STATUSES,
  SUBMISSION_LINK_URL_MAX_LENGTH as CONST_URL_MAX_LENGTH,
} from "./constants";
import {
  DEFAULT_ALLOWED_LINK_HOSTS,
  LinkCheckTransportError,
  SUBMISSION_LINK_CHECK_STATUSES,
  SUBMISSION_LINK_MAX_BYTES,
  SUBMISSION_LINK_MAX_REDIRECTS,
  SUBMISSION_LINK_TIMEOUT_MS,
  SUBMISSION_LINK_URL_MAX_LENGTH,
  isBotProtectionResponse,
  isFigmaPrivateResponse,
  isGoogleDrivePrivateResponse,
  parseAllowedLinkHosts,
  toSubmissionLinkApiError,
  validateSubmissionLinkUrl,
  verifySubmissionLink,
  type DnsResolvedAddress,
  type LinkCheckTransport,
  type LinkTransportRequest,
  type LinkTransportResponse,
} from "./link-check";
import { classifyIpAddress, isBlockedSsrfIp } from "./ip-range";
import {
  SUBMISSION_LINK_CHECK_STATUSES as INDEX_STATUSES,
  SUBMISSION_LINK_URL_MAX_LENGTH as INDEX_URL_MAX_LENGTH,
  classifyIpAddress as classifyIpFromIndex,
  isBlockedSsrfIp as isBlockedFromIndex,
} from "../index";

function createMockTransport(options: {
  readonly resolveDns?: (
    hostname: string,
    signal: AbortSignal,
  ) => Promise<readonly DnsResolvedAddress[]>;
  readonly request?: (input: LinkTransportRequest) => Promise<LinkTransportResponse>;
}): LinkCheckTransport {
  return {
    resolveDns:
      options.resolveDns ?? (() => Promise.resolve([{ address: "142.250.190.46", family: 4 }])),
    request:
      options.request ??
      (() =>
        Promise.resolve({
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
          bodyText: "<html><title>Public Document</title><body>OK</body></html>",
          truncated: false,
        })),
  };
}

describe("ip-range (phân loại IP chống SSRF)", () => {
  it("đồng bộ export giữa module ip-range và package index", () => {
    expect(classifyIpFromIndex).toBe(classifyIpAddress);
    expect(isBlockedFromIndex).toBe(isBlockedSsrfIp);
  });

  it.each([
    "142.250.190.46",
    "1.1.1.1",
    "8.8.8.8",
    "2606:4700:4700::1111",
    "2a00:1450:4001:830::200e",
    "::ffff:142.250.190.46",
    "::ffff:8efa:be2e",
  ])("cho phép địa chỉ IP công cộng %s", (ip) => {
    const res = classifyIpAddress(ip);
    expect(res.allowed).toBe(true);
    expect(isBlockedSsrfIp(ip)).toBe(false);
  });

  it.each([
    ["127.0.0.1", "LOOPBACK"],
    ["127.255.255.254", "LOOPBACK"],
    ["169.254.169.254", "LINK_LOCAL"],
    ["169.254.0.1", "LINK_LOCAL"],
    ["10.0.0.1", "PRIVATE_NETWORK"],
    ["172.16.0.1", "PRIVATE_NETWORK"],
    ["172.31.255.254", "PRIVATE_NETWORK"],
    ["192.168.1.1", "PRIVATE_NETWORK"],
    ["100.64.0.1", "CGNAT"],
    ["100.127.255.254", "CGNAT"],
    ["0.0.0.0", "UNSPECIFIED"],
    ["224.0.0.1", "MULTICAST"],
    ["192.0.2.1", "RESERVED"],
    ["198.18.0.1", "RESERVED"],
    ["255.255.255.255", "RESERVED"],
    ["192.88.99.1", "TRANSITION_MECHANISM"],
    ["::1", "LOOPBACK"],
    ["::", "UNSPECIFIED"],
    ["fe80::1", "LINK_LOCAL"],
    ["fe80::1%eth0", "ZONE_ID"],
    ["fc00::1", "ULA"],
    ["fd12:3456:789a::1", "ULA"],
    ["ff02::1", "MULTICAST"],
    ["2001:db8::1", "RESERVED"],
    ["2001::1", "TRANSITION_MECHANISM"],
    ["2002:7f00:0001::1", "TRANSITION_MECHANISM"],
    ["64:ff9b::10.0.0.1", "TRANSITION_MECHANISM"],
    ["64:ff9b:1::127.0.0.1", "TRANSITION_MECHANISM"],
    ["1000::1", "NON_GLOBAL_UNICAST"],
    ["::ffff:127.0.0.1", "IPV4_MAPPED_BLOCKED"],
    ["::ffff:7f00:1", "IPV4_MAPPED_BLOCKED"],
    ["::ffff:169.254.169.254", "IPV4_MAPPED_BLOCKED"],
    ["::ffff:10.0.0.1", "IPV4_MAPPED_BLOCKED"],
    ["::ffff:192.168.1.1", "IPV4_MAPPED_BLOCKED"],
    ["0:0:0:0:0:ffff:a9fe:a9fe", "IPV4_MAPPED_BLOCKED"],
    ["not-an-ip", "INVALID_IP"],
    ["0177.0.0.1", "INVALID_IP"],
  ] as const)("chặn địa chỉ nội bộ/không hợp lệ %s với lý do %s", (ip, reason) => {
    const res = classifyIpAddress(ip);
    expect(res.allowed).toBe(false);
    if (!res.allowed) {
      expect(res.reason).toBe(reason);
    }
    expect(isBlockedSsrfIp(ip)).toBe(true);
  });
});

describe("validateSubmissionLinkUrl (kiểm tra URL và allowlist)", () => {
  it.each([
    "https://drive.google.com/file/d/1abc/view?usp=sharing",
    "https://docs.google.com/presentation/d/xyz/edit",
    "https://figma.com/file/123/UD-NEXUS",
    "https://www.figma.com/design/123/Proto",
    "https://github.com/org/repo",
    "https://WWW.GITHUB.COM:443/org/repo",
  ])("chấp nhận URL HTTPS hợp lệ trong allowlist mặc định: %s", (url) => {
    const res = validateSubmissionLinkUrl(url);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.normalizedUrl.startsWith("https://")).toBe(true);
      expect(DEFAULT_ALLOWED_LINK_HOSTS).toContain(res.host);
    }
  });

  it.each([
    ["http://drive.google.com/file/d/1/view", "INSECURE_PROTOCOL"],
    ["ftp://drive.google.com/file/d/1/view", "INSECURE_PROTOCOL"],
    ["javascript:alert(1)", "INSECURE_PROTOCOL"],
    ["data:text/html,<script>alert(1)</script>", "INSECURE_PROTOCOL"],
    ["https://evil.example/payload", "DOMAIN_NOT_ALLOWED"],
    ["https://drive.google.com.evil.com/file", "DOMAIN_NOT_ALLOWED"],
    ["https://mygithub.com/org/repo", "DOMAIN_NOT_ALLOWED"],
    ["https://gist.github.com/user/123", "DOMAIN_NOT_ALLOWED"],
    ["https://xn--github-9ua.com/org/repo", "DOMAIN_NOT_ALLOWED"],
    ["https://drive.google.com@evil.com/file", "USERINFO_NOT_ALLOWED"],
    ["https://user:pass@github.com/org/repo", "USERINFO_NOT_ALLOWED"],
    ["https://drive.google.com:80/file", "PORT_NOT_ALLOWED"],
    ["https://drive.google.com:8080/file", "PORT_NOT_ALLOWED"],
    ["https://127.0.0.1/admin", "IP_HOST_NOT_ALLOWED"],
    ["https://169.254.169.254/latest/meta-data", "IP_HOST_NOT_ALLOWED"],
    ["https://[::1]/", "IP_HOST_NOT_ALLOWED"],
    ["https://[::ffff:127.0.0.1]/", "IP_HOST_NOT_ALLOWED"],
    ["https://2130706433/", "IP_HOST_NOT_ALLOWED"],
    ["https://0x7f000001/", "IP_HOST_NOT_ALLOWED"],
    ["https://0x7f.0.0.1/", "IP_HOST_NOT_ALLOWED"],
    ["https://drive.google.com./file", "INVALID_URL"],
    ["https://drive..google.com/file", "INVALID_URL"],
    ["https://drive.google.com\\@evil.com/", "INVALID_URL"],
    ["https://drive.google.com/file%0d%0aSet-Cookie:a=1", "INVALID_URL"],
    ["https://drive.google.com/file\n", "INVALID_URL"],
    ["", "INVALID_URL"],
    [`https://github.com/${"a".repeat(2040)}`, "INVALID_URL"],
  ] as const)("từ chối URL %s với failureReason %s", (rawUrl, expectedReason) => {
    const res = validateSubmissionLinkUrl(rawUrl);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.checkStatus).toBe("BLOCKED_DOMAIN");
      expect(res.failureReason).toBe(expectedReason);
    }
  });

  it("parseAllowedLinkHosts lọc bỏ wildcard hoặc entry không hợp lệ", () => {
    expect(
      parseAllowedLinkHosts(
        " youtube.com , *.google.com, https://bad.com, bitbucket.org , bad.org/path, bad.com. ",
      ),
    ).toEqual(["youtube.com", "bitbucket.org"]);
  });

  it("hỗ trợ additionalAllowedHosts cho cấu hình mở rộng", () => {
    const res = validateSubmissionLinkUrl("https://youtu.be/dQw4w9WgXcQ", {
      additionalAllowedHosts: ["youtu.be"],
    });
    expect(res).toEqual({
      ok: true,
      normalizedUrl: "https://youtu.be/dQw4w9WgXcQ",
      host: "youtu.be",
    });
  });
});

describe("verifySubmissionLink (SSRF, DNS pinning, redirect và Google Drive private)", () => {
  it("dùng hằng số chuẩn QT8 (5s, 3 redirects, 1 MB)", () => {
    expect(SUBMISSION_LINK_TIMEOUT_MS).toBe(5_000);
    expect(SUBMISSION_LINK_MAX_REDIRECTS).toBe(3);
    expect(SUBMISSION_LINK_MAX_BYTES).toBe(1_048_576);
  });

  it("kiểm tra thành công URL công khai và truyền pinnedIp vào transport", async () => {
    const requests: LinkTransportRequest[] = [];
    const transport = createMockTransport({
      resolveDns: () => Promise.resolve([{ address: "140.82.121.4", family: 4 }]),
      request: (input) => {
        requests.push(input);
        return Promise.resolve({
          status: 200,
          headers: { "content-type": "text/html" },
          bodyText: "<html><title>org/repo - GitHub</title></html>",
          truncated: false,
        });
      },
    });

    const result = await verifySubmissionLink("https://github.com/org/repo", transport);
    expect(result.ok).toBe(true);
    expect(result.checkStatus).toBe("PUBLIC_OK");
    expect(result.failureReason).toBeNull();
    expect(result.finalUrl).toBe("https://github.com/org/repo");
    expect(result.redirectCount).toBe(0);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.pinnedIp).toBe("140.82.121.4");
    expect(requests[0]?.family).toBe(4);
    expect(requests[0]?.maxBytes).toBe(1_048_576);
  });

  it.each([
    [["142.250.190.46", "127.0.0.1"]],
    [["142.250.190.46", "169.254.169.254"]],
    [["142.250.190.46", "10.0.0.8"]],
    [["2606:4700:4700::1111", "fc00::1"]],
    [["142.250.190.46", "::ffff:192.168.1.5"]],
  ])("chặn toàn bộ hop khi DNS trả nhiều địa chỉ trong đó có IP cấm (%j)", async (ips) => {
    const requestSpy = vi.fn<LinkCheckTransport["request"]>();
    const transport = createMockTransport({
      resolveDns: () => Promise.resolve(ips.map((address) => ({ address }))),
      request: requestSpy,
    });

    const result = await verifySubmissionLink(
      "https://drive.google.com/file/d/abc/view",
      transport,
    );
    expect(result.ok).toBe(false);
    expect(result.checkStatus).toBe("BLOCKED_DOMAIN");
    expect(result.failureReason).toBe("SSRF_IP_BLOCKED");
    expect(requestSpy).not.toHaveBeenCalled();
  });

  it("chặn DNS rebinding khi bước chuyển hướng quay lại cùng host nhưng DNS đổi sang 127.0.0.1", async () => {
    let dnsCallCount = 0;
    const requestedIps: string[] = [];
    const transport = createMockTransport({
      resolveDns: () => {
        dnsCallCount += 1;
        if (dnsCallCount === 1) {
          return Promise.resolve([{ address: "140.82.121.4", family: 4 }]);
        }
        return Promise.resolve([{ address: "127.0.0.1", family: 4 }]);
      },
      request: (input) => {
        requestedIps.push(input.pinnedIp);
        return Promise.resolve({
          status: 302,
          headers: { location: "https://github.com/org/repo/tree/main" },
          bodyText: "",
          truncated: false,
        });
      },
    });

    const result = await verifySubmissionLink("https://github.com/org/repo", transport);
    expect(result.ok).toBe(false);
    expect(result.checkStatus).toBe("BLOCKED_DOMAIN");
    expect(result.failureReason).toBe("SSRF_IP_BLOCKED");
    expect(requestedIps).toEqual(["140.82.121.4"]);
  });

  it("chặn redirect tới domain ngoài allowlist hoặc giao thức không an toàn", async () => {
    const requestSpy = vi.fn<LinkCheckTransport["request"]>(() =>
      Promise.resolve({
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data" },
        bodyText: "",
        truncated: false,
      }),
    );
    const transport = createMockTransport({ request: requestSpy });

    const res1 = await verifySubmissionLink("https://github.com/org/repo", transport);
    expect(res1.checkStatus).toBe("BLOCKED_DOMAIN");
    expect(res1.failureReason).toBe("INSECURE_PROTOCOL");
    expect(requestSpy).toHaveBeenCalledTimes(1);

    const transport2 = createMockTransport({
      request: () =>
        Promise.resolve({
          status: 301,
          headers: { location: "https://attacker.example/secret" },
          bodyText: "",
          truncated: false,
        }),
    });
    const res2 = await verifySubmissionLink("https://figma.com/file/1/demo", transport2);
    expect(res2.checkStatus).toBe("BLOCKED_DOMAIN");
    expect(res2.failureReason).toBe("REDIRECT_DOMAIN_NOT_ALLOWED");
  });

  it("theo dõi tối đa 3 redirect hợp lệ và chặn khi vượt 3 bước hoặc lặp vòng", async () => {
    let hop = 0;
    const validTransport = createMockTransport({
      request: () => {
        hop += 1;
        if (hop <= 3) {
          return Promise.resolve({
            status: 302,
            headers: { location: `https://www.github.com/hop-${hop}` },
            bodyText: "",
            truncated: false,
          });
        }
        return Promise.resolve({
          status: 200,
          headers: { "content-type": "text/html" },
          bodyText: "<html><title>Final Repo</title></html>",
          truncated: false,
        });
      },
    });
    const okRes = await verifySubmissionLink("https://github.com/start", validTransport);
    expect(okRes.ok).toBe(true);
    expect(okRes.redirectCount).toBe(3);
    expect(okRes.finalUrl).toBe("https://www.github.com/hop-3");

    let excessHop = 0;
    const excessTransport = createMockTransport({
      request: () => {
        excessHop += 1;
        return Promise.resolve({
          status: 302,
          headers: { location: `https://www.github.com/excess-${excessHop}` },
          bodyText: "",
          truncated: false,
        });
      },
    });
    const tooManyRes = await verifySubmissionLink("https://github.com/start", excessTransport);
    expect(tooManyRes.ok).toBe(false);
    expect(tooManyRes.checkStatus).toBe("UNREACHABLE");
    expect(tooManyRes.failureReason).toBe("TOO_MANY_REDIRECTS");

    const loopTransport = createMockTransport({
      request: (input) =>
        Promise.resolve({
          status: 302,
          headers: {
            location: input.url.endsWith("/a") ? "https://github.com/b" : "https://github.com/a",
          },
          bodyText: "",
          truncated: false,
        }),
    });
    const loopRes = await verifySubmissionLink("https://github.com/a", loopTransport);
    expect(loopRes.ok).toBe(false);
    expect(loopRes.checkStatus).toBe("UNREACHABLE");
    expect(loopRes.failureReason).toBe("REDIRECT_LOOP");
  });

  it("nhận diện Google Drive yêu cầu đăng nhập (redirect accounts.google.com hoặc HTTP 200 HTML)", async () => {
    const redirectTransport = createMockTransport({
      request: () =>
        Promise.resolve({
          status: 302,
          headers: {
            location:
              "https://accounts.google.com/ServiceLogin?continue=https://drive.google.com/file/d/1/view",
          },
          bodyText: "",
          truncated: false,
        }),
    });
    const res1 = await verifySubmissionLink(
      "https://drive.google.com/file/d/1/view",
      redirectTransport,
    );
    expect(res1.ok).toBe(false);
    expect(res1.checkStatus).toBe("PRIVATE");
    expect(res1.failureReason).toBe("GOOGLE_LOGIN_REQUIRED");

    const html200Transport = createMockTransport({
      request: () =>
        Promise.resolve({
          status: 200,
          headers: { "content-type": "text/html; charset=UTF-8" },
          bodyText:
            '<!doctype html><html><head><title>Sign in - Google Accounts</title></head><body><input id="identifierId" /></body></html>',
          truncated: false,
        }),
    });
    const res2 = await verifySubmissionLink(
      "https://docs.google.com/document/d/1/edit",
      html200Transport,
    );
    expect(res2.ok).toBe(false);
    expect(res2.checkStatus).toBe("PRIVATE");
    expect(res2.failureReason).toBe("GOOGLE_LOGIN_REQUIRED");

    expect(
      isGoogleDrivePrivateResponse("drive.google.com", {
        status: 200,
        headers: { "content-type": "text/html" },
        bodyText: "<html><title>Bạn cần có quyền truy cập</title></html>",
      }),
    ).toBe(true);

    // Không nhầm lẫn phản hồi không phải HTML hoặc trang public bình thường.
    expect(
      isGoogleDrivePrivateResponse("drive.google.com", {
        status: 200,
        headers: { "content-type": "application/pdf" },
        bodyText: "Sign in - Google Accounts",
      }),
    ).toBe(false);
    // Regression (PR #264): Google Docs công khai chứa cụm từ thông thường trong title, script hoặc đoạn văn không bị xếp PRIVATE.
    expect(
      isGoogleDrivePrivateResponse("docs.google.com", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        bodyText:
          "<!doctype html><html><head><title>Request Access Management - Google Docs</title></head><body><p>Overview</p></body></html>",
      }),
    ).toBe(false);
    expect(
      isGoogleDrivePrivateResponse("docs.google.com", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        bodyText:
          '<!doctype html><html><head><title>Lab Guide - Google Docs</title></head><body><script>const msg = "If you need access to the lab, ask"; const fake = \'<input id="identifierId">\';</script></body></html>',
      }),
    ).toBe(false);
    const englishLessonRes = await verifySubmissionLink(
      "https://docs.google.com/document/d/public-lesson/edit",
      createMockTransport({
        request: () =>
          Promise.resolve({
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
            bodyText: "<title>English lesson</title><p>You need access to a library.</p>",
            truncated: false,
          }),
      }),
    );
    expect(englishLessonRes.ok).toBe(true);
    expect(englishLessonRes.checkStatus).toBe("PUBLIC_OK");

    // Các dấu hiệu cấu trúc form đăng nhập hoặc nút/form xin quyền thực sự vẫn phải nhận diện là PRIVATE.
    expect(
      isGoogleDrivePrivateResponse("docs.google.com", {
        status: 200,
        headers: { "content-type": "text/html" },
        bodyText:
          '<html><head><title>Google Docs</title></head><body><form method="post" action="https://accounts.google.com/ServiceLoginAuth"></form></body></html>',
      }),
    ).toBe(true);
    expect(
      isGoogleDrivePrivateResponse("docs.google.com", {
        status: 200,
        headers: { "content-type": "text/html" },
        bodyText:
          '<html><head><title>Google Drive</title></head><body><button id="request-access-button">Request access</button></body></html>',
      }),
    ).toBe(true);
    expect(
      isGoogleDrivePrivateResponse("docs.google.com", {
        status: 200,
        headers: { "content-type": "text/html" },
        bodyText:
          '<html><head><title>Google Docs</title></head><body><form action="/document/d/1/requestaccess" method="post"></form></body></html>',
      }),
    ).toBe(true);
    // Không chấp nhận redirect giả mạo có userinfo hoặc cổng lạ tới accounts.google.com.
    const spoofedGoogleRedirectTransport = createMockTransport({
      request: () =>
        Promise.resolve({
          status: 302,
          headers: { location: "https://user@accounts.google.com:8443/ServiceLogin" },
          bodyText: "",
          truncated: false,
        }),
    });
    const resSpoofed = await verifySubmissionLink(
      "https://drive.google.com/file/d/1/view",
      spoofedGoogleRedirectTransport,
    );
    expect(resSpoofed.checkStatus).toBe("BLOCKED_DOMAIN");
    expect(resSpoofed.failureReason).toBe("USERINFO_NOT_ALLOWED");
  });

  it("xử lý lỗi timeout, DNS và mã HTTP mà không làm rò rỉ lỗi nội bộ", async () => {
    const timeoutTransport = createMockTransport({
      request: () =>
        Promise.reject(new LinkCheckTransportError("REQUEST_TIMEOUT", "Quá thời hạn.")),
    });
    const timeoutRes = await verifySubmissionLink("https://figma.com/file/123", timeoutTransport);
    expect(timeoutRes.checkStatus).toBe("UNREACHABLE");
    expect(timeoutRes.failureReason).toBe("REQUEST_TIMEOUT");

    const notFoundTransport = createMockTransport({
      request: () =>
        Promise.resolve({
          status: 404,
          headers: { "content-type": "text/html" },
          bodyText: "Not found",
          truncated: false,
        }),
    });
    const notFoundRes = await verifySubmissionLink(
      "https://github.com/org/missing",
      notFoundTransport,
    );
    expect(notFoundRes.checkStatus).toBe("UNREACHABLE");
    expect(notFoundRes.failureReason).toBe("HTTP_NOT_FOUND");

    const apiErrBlocked = toSubmissionLinkApiError({
      ok: false,
      checkStatus: "BLOCKED_DOMAIN",
      failureReason: "SSRF_IP_BLOCKED",
      normalizedUrl: "https://github.com/a",
      host: "github.com",
      finalUrl: "https://github.com/a",
      redirectCount: 0,
      checkedAt: new Date(),
    });
    expect(apiErrBlocked.errorCode).toBe("LINK_DOMAIN_NOT_ALLOWED");
    expect(apiErrBlocked.statusCode).toBe(400);

    const apiErrPrivate = toSubmissionLinkApiError({
      ok: false,
      checkStatus: "PRIVATE",
      failureReason: "GOOGLE_LOGIN_REQUIRED",
      normalizedUrl: "https://drive.google.com/file/d/1/view",
      host: "drive.google.com",
      finalUrl: "https://drive.google.com/file/d/1/view",
      redirectCount: 0,
      checkedAt: new Date(),
    });
    expect(apiErrPrivate.errorCode).toBe("LINK_NOT_PUBLIC");
    expect(apiErrPrivate.statusCode).toBe(409);
  });

  it("additionalAllowedHosts không vô hiệu hóa HTTPS, userinfo, cổng hay chặn localhost/IP", () => {
    expect(
      parseAllowedLinkHosts(
        "youtu.be, localhost, sub.localhost, api.local, meta.internal, 127.0.0.1, [::1]",
      ),
    ).toEqual(["youtu.be"]);

    const opts = { additionalAllowedHosts: ["youtu.be", "localhost", "127.0.0.1"] };
    expect(validateSubmissionLinkUrl("http://youtu.be/abc", opts)).toMatchObject({
      ok: false,
      failureReason: "INSECURE_PROTOCOL",
    });
    expect(validateSubmissionLinkUrl("https://user@youtu.be/abc", opts)).toMatchObject({
      ok: false,
      failureReason: "USERINFO_NOT_ALLOWED",
    });
    expect(validateSubmissionLinkUrl("https://youtu.be:8443/abc", opts)).toMatchObject({
      ok: false,
      failureReason: "PORT_NOT_ALLOWED",
    });
    expect(validateSubmissionLinkUrl("https://localhost/abc", opts)).toMatchObject({
      ok: false,
      failureReason: "DOMAIN_NOT_ALLOWED",
    });
    expect(validateSubmissionLinkUrl("https://127.0.0.1/abc", opts)).toMatchObject({
      ok: false,
      failureReason: "IP_HOST_NOT_ALLOWED",
    });
  });

  it("giới hạn 1 MB không phân loại PUBLIC_OK sai khi HTML Google Drive bị cắt trước <title>/<head>", async () => {
    const truncatedUnclosedHtml = createMockTransport({
      request: () =>
        Promise.resolve({
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
          bodyText: `<html><!-- ${"x".repeat(512)}`,
          truncated: true,
        }),
    });
    const resTruncated = await verifySubmissionLink(
      "https://drive.google.com/file/d/1/view",
      truncatedUnclosedHtml,
    );
    expect(resTruncated.ok).toBe(false);
    expect(resTruncated.checkStatus).toBe("UNREACHABLE");
    expect(resTruncated.failureReason).toBe("RESPONSE_TRUNCATED");

    const truncatedPublicDoc = createMockTransport({
      request: () =>
        Promise.resolve({
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
          bodyText: "<html><head><title>Public Slide</title></head><body>...",
          truncated: true,
        }),
    });
    const resValidTruncated = await verifySubmissionLink(
      "https://docs.google.com/presentation/d/1/edit",
      truncatedPublicDoc,
    );
    expect(resValidTruncated.ok).toBe(true);
    expect(resValidTruncated.checkStatus).toBe("PUBLIC_OK");

    const truncatedPdf = createMockTransport({
      request: () =>
        Promise.resolve({
          status: 200,
          headers: { "content-type": "application/pdf" },
          bodyText: "%PDF-1.7...",
          truncated: true,
        }),
    });
    const resPdf = await verifySubmissionLink("https://drive.google.com/uc?id=1", truncatedPdf);
    expect(resPdf.ok).toBe(true);
    expect(resPdf.checkStatus).toBe("PUBLIC_OK");
  });

  it("áp dụng ngân sách timeout 5 giây chung cho toàn bộ DNS, kết nối và redirect", async () => {
    let clockMs = 1_000;
    const transport = createMockTransport({
      resolveDns: () => {
        clockMs += 2_600;
        return Promise.resolve([{ address: "140.82.121.4", family: 4 }]);
      },
      request: () => {
        clockMs += 2_600;
        return Promise.resolve({
          status: 302,
          headers: { location: "https://www.github.com/hop-2" },
          bodyText: "",
          truncated: false,
        });
      },
    });
    const result = await verifySubmissionLink("https://github.com/hop-1", transport, {
      timeoutMs: 5_000,
      now: () => new Date(clockMs),
    });
    expect(result.ok).toBe(false);
    expect(result.checkStatus).toBe("UNREACHABLE");
    expect(result.failureReason).toBe("REQUEST_TIMEOUT");
  });

  it("dùng chung một nguồn định nghĩa hằng số trạng thái và độ dài URL với package index", () => {
    expect(SUBMISSION_LINK_CHECK_STATUSES).toBe(CONST_STATUSES);
    expect(INDEX_STATUSES).toBe(CONST_STATUSES);
    expect(SUBMISSION_LINK_URL_MAX_LENGTH).toBe(CONST_URL_MAX_LENGTH);
    expect(INDEX_URL_MAX_LENGTH).toBe(CONST_URL_MAX_LENGTH);
  });

  it("nhận diện đường dẫn đăng nhập trực tiếp ở URL đầu vào là PRIVATE / LOGIN_REQUIRED", async () => {
    const requestSpy = vi.fn<LinkCheckTransport["request"]>(() =>
      Promise.resolve({
        status: 200,
        headers: { "content-type": "text/html" },
        bodyText: "<html><title>Sign in to GitHub</title></html>",
        truncated: false,
      }),
    );
    const transport = createMockTransport({ request: requestSpy });

    for (const loginUrl of [
      "https://github.com/login",
      "https://www.github.com/login?return_to=%2Forg%2Frepo",
      "https://www.figma.com/login",
    ]) {
      const res = await verifySubmissionLink(loginUrl, transport);
      expect(res.ok).toBe(false);
      expect(res.checkStatus).toBe("PRIVATE");
      expect(res.failureReason).toBe("LOGIN_REQUIRED");
      expect(res.redirectCount).toBe(0);
    }
    expect(requestSpy).not.toHaveBeenCalled();

    const redirectLoginRes = await verifySubmissionLink(
      "https://github.com/private-org/private-repo",
      createMockTransport({
        request: () =>
          Promise.resolve({
            status: 302,
            headers: { location: "https://github.com/login" },
            bodyText: "",
            truncated: false,
          }),
      }),
    );
    expect(redirectLoginRes.ok).toBe(false);
    expect(redirectLoginRes.checkStatus).toBe("PRIVATE");
    expect(redirectLoginRes.failureReason).toBe("LOGIN_REQUIRED");
  });

  it("phân biệt Figma chặn bot (CloudFront/AWS WAF) với trang yêu cầu quyền thực sự", async () => {
    const cloudFront403 = {
      status: 403,
      headers: { server: "CloudFront", "content-type": "text/html" },
      bodyText:
        "<!DOCTYPE HTML><HTML><HEAD><TITLE>ERROR: The request could not be satisfied</TITLE></HEAD><BODY><H1>403 ERROR</H1><H2>The request could not be satisfied.</H2>Request blocked. Generated by cloudfront (CloudFront)</BODY></HTML>",
      truncated: false,
    } satisfies LinkTransportResponse;
    expect(isBotProtectionResponse(cloudFront403)).toBe(true);
    expect(isFigmaPrivateResponse("www.figma.com", cloudFront403)).toBe(false);

    const communityRes = await verifySubmissionLink(
      "https://www.figma.com/community",
      createMockTransport({ request: () => Promise.resolve(cloudFront403) }),
    );
    expect(communityRes.ok).toBe(false);
    expect(communityRes.checkStatus).toBe("UNREACHABLE");
    expect(communityRes.failureReason).toBe("BOT_PROTECTION_BLOCKED");

    const awsWaf405 = {
      status: 405,
      headers: { server: "CloudFront", "content-type": "text/html; charset=UTF-8" },
      bodyText:
        '<!DOCTYPE html><html><head><title>Human Verification</title><script>window.awsWafCookieDomainList = ["figma.com"];</script></head></html>',
      truncated: false,
    } satisfies LinkTransportResponse;
    const wafRes = await verifySubmissionLink(
      "https://www.figma.com/community/file/1157933104338180828",
      createMockTransport({ request: () => Promise.resolve(awsWaf405) }),
    );
    expect(wafRes.ok).toBe(false);
    expect(wafRes.checkStatus).toBe("UNREACHABLE");
    expect(wafRes.failureReason).toBe("BOT_PROTECTION_BLOCKED");

    // 403 Figma thiếu dấu hiệu request_permissions cũng không được kết luận PRIVATE.
    const ambiguousFigma403 = await verifySubmissionLink(
      "https://www.figma.com/design/abc/Unknown",
      createMockTransport({
        request: () =>
          Promise.resolve({
            status: 403,
            headers: { "content-type": "text/html" },
            bodyText: "<html><head><title>Forbidden</title></head></html>",
            truncated: false,
          }),
      }),
    );
    expect(ambiguousFigma403.ok).toBe(false);
    expect(ambiguousFigma403.checkStatus).toBe("UNREACHABLE");
    expect(ambiguousFigma403.failureReason).toBe("HTTP_ACCESS_UNCONFIRMED");

    // File Figma công khai (entrypoint_variant="figma_app") -> PUBLIC_OK.
    const publicFigmaRes = await verifySubmissionLink(
      "https://www.figma.com/file/I9McFfaLu1RiiWp5IP3YjE/activist_designs",
      createMockTransport({
        request: () =>
          Promise.resolve({
            status: 200,
            headers: { "content-type": "text/html;charset=utf-8" },
            bodyText:
              '<!DOCTYPE html><html><head><meta name="entrypoint_variant" content="figma_app" /><title>Figma</title></head></html>',
            truncated: false,
          }),
      }),
    );
    expect(publicFigmaRes.ok).toBe(true);
    expect(publicFigmaRes.checkStatus).toBe("PUBLIC_OK");

    // File Figma riêng tư/không truy cập được (entrypoint_variant="request_permissions") -> PRIVATE.
    const privateFigmaRes = await verifySubmissionLink(
      "https://www.figma.com/design/private123/Secret",
      createMockTransport({
        request: () =>
          Promise.resolve({
            status: 403,
            headers: { "content-type": "text/html;charset=utf-8" },
            bodyText:
              '<!DOCTYPE html><html><head><meta name="entrypoint_variant" content="request_permissions" /><title>Figma</title></head></html>',
            truncated: false,
          }),
      }),
    );
    expect(privateFigmaRes.ok).toBe(false);
    expect(privateFigmaRes.checkStatus).toBe("PRIVATE");
    expect(privateFigmaRes.failureReason).toBe("HTTP_ACCESS_DENIED");
  });
});
