import { createSign, generateKeyPairSync } from "node:crypto";
import { EventEmitter } from "node:events";
import type { ClientRequest, IncomingMessage } from "node:http";
import * as https from "node:https";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { LinkCheckTransportError, verifySubmissionLink } from "@ud-nexus/core";

import {
  createNodeLinkCheckTransport,
  verifySubmissionLinkWithNode,
  type NodeHttpsRequestFn,
} from "./transport";

function encodeDerLength(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), encodeDerLength(content.length), content]);
}

const derSeq = (items: readonly Buffer[]) => derTlv(0x30, Buffer.concat(items));
const derSet = (items: readonly Buffer[]) => derTlv(0x31, Buffer.concat(items));
const derInt = (bytes: readonly number[]) => derTlv(0x02, Buffer.from(bytes));
const derBool = (val: boolean) => derTlv(0x01, Buffer.from([val ? 0xff : 0x00]));
const derNull = () => Buffer.from([0x05, 0x00]);
const derOctet = (buf: Buffer) => derTlv(0x04, buf);
const derBitString = (buf: Buffer) => derTlv(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
const derUtf8 = (str: string) => derTlv(0x0c, Buffer.from(str, "utf8"));
const derUtcTime = (str: string) => derTlv(0x17, Buffer.from(str, "ascii"));

function derOid(oid: string): Buffer {
  const parts = oid.split(".").map(Number);
  const out: number[] = [parts[0]! * 40 + parts[1]!];
  for (const val of parts.slice(2)) {
    const seg: number[] = [val & 0x7f];
    let v = val >>> 7;
    while (v > 0) {
      seg.unshift((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    out.push(...seg);
  }
  return derTlv(0x06, Buffer.from(out));
}

function generateSelfSignedCert(): {
  readonly key: Buffer;
  readonly cert: Buffer;
} {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const spkiDer = publicKey.export({ type: "spki", format: "der" });
  const sha256WithRsaAlg = derSeq([derOid("1.2.840.113549.1.1.11"), derNull()]);
  const name = derSeq([derSet([derSeq([derOid("2.5.4.3"), derUtf8("drive.google.com")])])]);

  const sanHosts = [
    "drive.google.com",
    "docs.google.com",
    "github.com",
    "www.github.com",
    "figma.com",
  ];
  const sanExt = derSeq([
    derOid("2.5.29.17"),
    derOctet(derSeq(sanHosts.map((host) => derTlv(0x82, Buffer.from(host, "ascii"))))),
  ]);
  const basicConstraintsExt = derSeq([
    derOid("2.5.29.19"),
    derBool(true),
    derOctet(derSeq([derBool(true)])),
  ]);
  const extensions = derTlv(0xa3, derSeq([basicConstraintsExt, sanExt]));

  const tbs = derSeq([
    derTlv(0xa0, derInt([0x02])),
    derInt([0x01]),
    sha256WithRsaAlg,
    name,
    derSeq([derUtcTime("250101000000Z"), derUtcTime("350101000000Z")]),
    name,
    spkiDer,
    extensions,
  ]);

  const signature = createSign("SHA256").update(tbs).sign(privateKey);
  const certDer = derSeq([tbs, sha256WithRsaAlg, derBitString(signature)]);
  const b64 = certDer.toString("base64").replace(/(.{64})/g, "$1\n");
  const certPem = `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;

  return {
    key: Buffer.from(privateKey.export({ type: "pkcs8", format: "pem" })),
    cert: Buffer.from(certPem, "utf8"),
  };
}

describe("createNodeLinkCheckTransport (bộ vận chuyển Node chống SSRF)", () => {
  it("chặn IP nội bộ và metadata 169.254.169.254 trước khi mở kết nối httpsRequest", async () => {
    const httpsSpy = vi.fn<NodeHttpsRequestFn>();
    const transport = createNodeLinkCheckTransport({
      dnsLookup: () => Promise.resolve([{ address: "169.254.169.254", family: 4 }]),
      httpsRequest: httpsSpy,
    });

    const result = await verifySubmissionLink("https://drive.google.com/file/d/1/view", transport);
    expect(result.checkStatus).toBe("BLOCKED_DOMAIN");
    expect(result.failureReason).toBe("SSRF_IP_BLOCKED");
    expect(httpsSpy).not.toHaveBeenCalled();
  });

  it("truyền lookup cố định pinnedIp, tắt agent và autoSelectFamily, đồng thời ẩn lỗi DNS/TLS thô", async () => {
    const dnsNotFoundTransport = createNodeLinkCheckTransport({
      dnsLookup: () => {
        const err = Object.assign(new Error("getaddrinfo ENOTFOUND internal.corp"), {
          code: "ENOTFOUND",
        });
        return Promise.reject(err);
      },
    });
    const resDns = await verifySubmissionLink("https://github.com/org/repo", dnsNotFoundTransport);
    expect(resDns.checkStatus).toBe("UNREACHABLE");
    expect(resDns.failureReason).toBe("DNS_NOT_FOUND");

    // Kiểm tra phòng vệ socket remoteAddress khi kết nối thực tế ra IP bị chặn.
    let capturedLookupResult: string | undefined;
    const rogueSocketTransport = createNodeLinkCheckTransport({
      dnsLookup: () => Promise.resolve([{ address: "140.82.121.4", family: 4 }]),
      httpsRequest: (_url: string | URL, opts: https.RequestOptions) => {
        const lookupFn = opts.lookup as (
          host: string,
          options: { all?: boolean },
          cb: (err: NodeJS.ErrnoException | null, addr: unknown, family?: number) => void,
        ) => void;
        lookupFn("github.com", { all: true }, (_err, addresses) => {
          const list = addresses as { address: string; family: number }[];
          capturedLookupResult = list[0]?.address;
        });

        expect(opts.agent).toBe(false);
        expect((opts as { autoSelectFamily?: boolean }).autoSelectFamily).toBe(false);

        const req = new EventEmitter() as unknown as ClientRequest;
        req.end = (() => {
          const fakeSocket = new EventEmitter() as EventEmitter & {
            connecting: boolean;
            remoteAddress?: string;
          };
          fakeSocket.connecting = true;
          fakeSocket.remoteAddress = "127.0.0.1";
          req.emit("socket", fakeSocket);
          fakeSocket.emit("connect");
          return req;
        }) as ClientRequest["end"];
        req.destroy = (err?: Error) => {
          if (err) req.emit("error", err);
          return req;
        };
        return req;
      },
    });

    const resRogueSocket = await verifySubmissionLink(
      "https://github.com/org/repo",
      rogueSocketTransport,
    );
    expect(capturedLookupResult).toBe("140.82.121.4");
    expect(resRogueSocket.checkStatus).toBe("BLOCKED_DOMAIN");
    expect(resRogueSocket.failureReason).toBe("SSRF_IP_BLOCKED");
  });

  it("ánh xạ lỗi chứng chỉ TLS sang TLS_ERROR an toàn", async () => {
    const transport = createNodeLinkCheckTransport({
      dnsLookup: () => Promise.resolve([{ address: "140.82.121.4", family: 4 }]),
      httpsRequest: () => {
        const req = new EventEmitter() as unknown as ClientRequest;
        req.end = (() => {
          const tlsErr = Object.assign(new Error("self-signed certificate in chain"), {
            code: "DEPTH_ZERO_SELF_SIGNED_CERT",
          });
          req.emit("error", tlsErr);
          return req;
        }) as ClientRequest["end"];
        req.destroy = () => req;
        return req;
      },
    });

    const result = await verifySubmissionLink("https://github.com/org/repo", transport);
    expect(result.checkStatus).toBe("UNREACHABLE");
    expect(result.failureReason).toBe("TLS_ERROR");
  });
});

describe("verifySubmissionLinkWithNode (kiểm thử tích hợp HTTPS loopback TLS cục bộ)", () => {
  let caCert: Buffer;
  let server: https.Server | undefined;
  let serverPort = 0;

  beforeAll(async () => {
    const generated = generateSelfSignedCert();
    caCert = generated.cert;

    server = https.createServer({ key: generated.key, cert: generated.cert }, (req, res) => {
      const path = req.url ?? "/";
      if (path === "/public-doc") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end("<html><head><title>Public Design</title></head><body>Ready</body></html>");
        return;
      }
      if (path === "/private-drive-200") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(
          '<html><head><title>Sign in - Google Accounts</title></head><body><input id="identifierId"></body></html>',
        );
        return;
      }
      if (path === "/private-drive-302") {
        res.writeHead(302, {
          location:
            "https://accounts.google.com/ServiceLogin?continue=https://drive.google.com/private-drive-302",
        });
        res.end();
        return;
      }
      if (path === "/redirect-hop-1") {
        res.writeHead(302, { location: "https://www.github.com/public-doc" });
        res.end();
        return;
      }
      if (path === "/redirect-external") {
        res.writeHead(302, { location: "https://attacker.example/steal" });
        res.end();
        return;
      }
      if (path === "/figma-community-waf") {
        res.writeHead(403, { server: "CloudFront", "content-type": "text/html" });
        res.end(
          "<html><head><title>ERROR: The request could not be satisfied</title></head><body>Request blocked. Generated by cloudfront (CloudFront)</body></html>",
        );
        return;
      }
      if (path === "/figma-private") {
        res.writeHead(403, { "content-type": "text/html; charset=utf-8" });
        res.end(
          '<html><head><meta name="entrypoint_variant" content="request_permissions" /><title>Figma</title></head></html>',
        );
        return;
      }
      if (path === "/large-body") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        const chunk = "a".repeat(2048);
        for (let i = 0; i < 8; i += 1) {
          res.write(chunk);
        }
        res.end();
        return;
      }
      if (path === "/slow") {
        setTimeout(() => {
          if (!res.destroyed) {
            res.writeHead(200, { "content-type": "text/plain" });
            res.end("too-late");
          }
        }, 400);
        return;
      }
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
    });

    await new Promise<void>((resolve) => {
      server!.listen(0, "127.0.0.1", () => {
        const addr = server!.address();
        if (addr && typeof addr === "object") {
          serverPort = addr.port;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (server !== undefined) {
      await new Promise<void>((resolve) => {
        server!.close(() => resolve());
      });
    }
  });

  function createLoopbackOptions(extra?: {
    readonly maxBytes?: number;
    readonly timeoutMs?: number;
  }) {
    const pinnedLookupCalls: string[] = [];
    const routedHttpsRequest: NodeHttpsRequestFn = (
      url: string | URL,
      opts: https.RequestOptions,
      cb?: (res: IncomingMessage) => void,
    ) => {
      const parsed = new URL(typeof url === "string" ? url : url.toString());
      parsed.port = String(serverPort);

      const originalLookup = opts.lookup;
      const wrappedLookup: https.RequestOptions["lookup"] = (hostname, lookupOpts, callback) => {
        if (typeof originalLookup === "function") {
          (
            originalLookup as (
              h: string,
              o: unknown,
              c: (err: NodeJS.ErrnoException | null, addr: unknown, family?: number) => void,
            ) => void
          )(hostname, lookupOpts, (err, addr, family) => {
            const resolvedIp = Array.isArray(addr)
              ? String((addr[0] as { address: string }).address)
              : String(addr);
            pinnedLookupCalls.push(resolvedIp);
            // Ghi nhận IP đã ghim từ transport, rồi định tuyến TCP cục bộ vào loopback test server.
            const routedAddr = Array.isArray(addr)
              ? [{ address: "127.0.0.1", family: 4 }]
              : "127.0.0.1";
            (
              callback as (
                err: NodeJS.ErrnoException | null,
                addr: unknown,
                family?: number,
              ) => void
            )(err, routedAddr, err ? family : 4);
          });
        }
      };

      return https.request(parsed, { ...opts, lookup: wrappedLookup }, cb);
    };

    return {
      pinnedLookupCalls,
      options: {
        maxBytes: extra?.maxBytes,
        timeoutMs: extra?.timeoutMs,
        transport: {
          dnsLookup: () => Promise.resolve([{ address: "140.82.121.4", family: 4 }]),
          httpsRequest: routedHttpsRequest,
          tlsOptions: { ca: caCert, rejectUnauthorized: true },
          isAllowedIp: (ip: string) => ip === "140.82.121.4" || ip === "127.0.0.1",
        },
      },
    };
  }

  it("chặn loopback mặc định khi không bật ngoại lệ isAllowedIp trong test", async () => {
    const result = await verifySubmissionLinkWithNode("https://drive.google.com/public-doc", {
      transport: {
        dnsLookup: () => Promise.resolve([{ address: "127.0.0.1", family: 4 }]),
      },
    });
    expect(result.checkStatus).toBe("BLOCKED_DOMAIN");
    expect(result.failureReason).toBe("SSRF_IP_BLOCKED");
  });

  it("kết nối TLS thực tế qua socket lookup pinning cho trang công khai và redirect hợp lệ", async () => {
    const { pinnedLookupCalls, options } = createLoopbackOptions();
    const resPublic = await verifySubmissionLinkWithNode(
      "https://github.com/redirect-hop-1",
      options,
    );
    expect(resPublic.ok).toBe(true);
    expect(resPublic.checkStatus).toBe("PUBLIC_OK");
    expect(resPublic.redirectCount).toBe(1);
    expect(resPublic.finalUrl).toBe("https://www.github.com/public-doc");
    expect(pinnedLookupCalls).toEqual(["140.82.121.4", "140.82.121.4"]);
  });

  it("nhận diện Google Drive đăng nhập (200 HTML và 302 accounts.google.com) mà không tự follow redirect", async () => {
    const { options: opt200 } = createLoopbackOptions();
    const res200 = await verifySubmissionLinkWithNode(
      "https://drive.google.com/private-drive-200",
      opt200,
    );
    expect(res200.checkStatus).toBe("PRIVATE");
    expect(res200.failureReason).toBe("GOOGLE_LOGIN_REQUIRED");

    const { options: opt302 } = createLoopbackOptions();
    const res302 = await verifySubmissionLinkWithNode(
      "https://docs.google.com/private-drive-302",
      opt302,
    );
    expect(res302.checkStatus).toBe("PRIVATE");
    expect(res302.failureReason).toBe("GOOGLE_LOGIN_REQUIRED");
  });

  it("chặn redirect sang tên miền ngoài allowlist trước khi thực hiện request thứ hai", async () => {
    const { pinnedLookupCalls, options } = createLoopbackOptions();
    const res = await verifySubmissionLinkWithNode("https://github.com/redirect-external", options);
    expect(res.checkStatus).toBe("BLOCKED_DOMAIN");
    expect(res.failureReason).toBe("REDIRECT_DOMAIN_NOT_ALLOWED");
    expect(pinnedLookupCalls).toHaveLength(1);
  });

  it("ngắt stream an toàn khi phản hồi vượt maxBytes và xử lý timeout thực tế", async () => {
    const { options: cappedOpts } = createLoopbackOptions({ maxBytes: 4096 });
    const resLarge = await verifySubmissionLinkWithNode(
      "https://github.com/large-body",
      cappedOpts,
    );
    expect(resLarge.ok).toBe(true);
    expect(resLarge.checkStatus).toBe("PUBLIC_OK");

    const { options: slowOpts } = createLoopbackOptions({ timeoutMs: 120 });
    const resSlow = await verifySubmissionLinkWithNode("https://github.com/slow", slowOpts);
    expect(resSlow.ok).toBe(false);
    expect(resSlow.checkStatus).toBe("UNREACHABLE");
    expect(resSlow.failureReason).toBe("REQUEST_TIMEOUT");
  });

  it("ném đúng LinkCheckTransportError khi URL đầu vào transport không phải HTTPS", async () => {
    const transport = createNodeLinkCheckTransport();
    await expect(
      transport.request({
        url: "http://drive.google.com/file",
        host: "drive.google.com",
        pinnedIp: "142.250.190.46",
        family: 4,
        timeoutMs: 1000,
        maxBytes: 1024,
        signal: new AbortController().signal,
      }),
    ).rejects.toBeInstanceOf(LinkCheckTransportError);
  });

  it("vẫn kiểm tra khớp hostname chứng chỉ TLS/SNI khi ghim IP và từ chối cấu hình test ở production", async () => {
    // Chứng chỉ loopback chỉ chứa drive.google.com, docs.google.com, github.com, www.github.com, figma.com.
    // Khi kết nối tới www.figma.com qua IP đã ghim, TLS hostname verification phải từ chối dù CA hợp lệ.
    const { options } = createLoopbackOptions();
    const resMismatch = await verifySubmissionLinkWithNode(
      "https://www.figma.com/public-doc",
      options,
    );
    expect(resMismatch.ok).toBe(false);
    expect(resMismatch.checkStatus).toBe("UNREACHABLE");
    expect(resMismatch.failureReason).toBe("TLS_ERROR");

    vi.stubEnv("NODE_ENV", "production");
    try {
      expect(() => createNodeLinkCheckTransport({ tlsOptions: { ca: caCert } })).toThrow();
      expect(() => createNodeLinkCheckTransport({ isAllowedIp: () => true })).toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("phân biệt Figma CloudFront 403 với Figma request_permissions 403 qua loopback TLS", async () => {
    const { options: optWaf } = createLoopbackOptions();
    const wafRes = await verifySubmissionLinkWithNode(
      "https://figma.com/figma-community-waf",
      optWaf,
    );
    expect(wafRes.ok).toBe(false);
    expect(wafRes.checkStatus).toBe("UNREACHABLE");
    expect(wafRes.failureReason).toBe("BOT_PROTECTION_BLOCKED");

    const { options: optPriv } = createLoopbackOptions();
    const privRes = await verifySubmissionLinkWithNode("https://figma.com/figma-private", optPriv);
    expect(privRes.ok).toBe(false);
    expect(privRes.checkStatus).toBe("PRIVATE");
    expect(privRes.failureReason).toBe("HTTP_ACCESS_DENIED");
  });
});
