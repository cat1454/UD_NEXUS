// Bộ vận chuyển kiểm tra liên kết dùng Node `node:dns/promises` và `node:https` (N08, QT8, T-057).
// Ghim chặt IP đã qua kiểm tra SSRF vào `lookup` của socket và kiểm lại `socket.remoteAddress`,
// không dùng connection pool, không tự động follow redirect, giới hạn 5s và đọc tối đa 1 MB.
import type { ClientRequest, IncomingMessage } from "node:http";
import type { LookupAddress } from "node:dns";
import { lookup as nodeDnsLookup } from "node:dns/promises";
import * as https from "node:https";
import { isIP } from "node:net";

import {
  LinkCheckTransportError,
  isBlockedSsrfIp,
  verifySubmissionLink,
  type DnsResolvedAddress,
  type LinkCheckTransport,
  type LinkTransportRequest,
  type LinkTransportResponse,
  type SubmissionLinkVerificationResult,
  type VerifySubmissionLinkOptions,
} from "@ud-nexus/core";

const DEFAULT_USER_AGENT = "UD-NEXUS-LinkChecker/1.0 (+https://nexus.udn.vn)";

export type NodeDnsLookupFn = (
  hostname: string,
  options: { readonly all: true; readonly verbatim: true },
) => Promise<readonly LookupAddress[]>;

export type NodeHttpsRequestFn = (
  url: string | URL,
  options: https.RequestOptions,
  callback?: (res: IncomingMessage) => void,
) => ClientRequest;

export interface NodeLinkCheckTransportOptions {
  /** Thay thế `dns.lookup` khi kiểm thử đơn vị. */
  readonly dnsLookup?: NodeDnsLookupFn;
  /** Thay thế `https.request` khi kiểm thử đơn vị hoặc định tuyến cổng thử nghiệm cục bộ. */
  readonly httpsRequest?: NodeHttpsRequestFn;
  /** Cho phép tùy chỉnh CA thử nghiệm khi kiểm thử TLS cục bộ; bị cấm ở NODE_ENV=production. */
  readonly tlsOptions?: Readonly<Pick<https.RequestOptions, "ca">>;
  /** Ghi đè hàm kiểm tra IP hợp lệ chỉ dùng cho test fixture cục bộ; bị cấm ở NODE_ENV=production. */
  readonly isAllowedIp?: (ip: string) => boolean;
}

function classifyDnsError(error: unknown): LinkCheckTransportError {
  const code = getErrorCode(error);
  if (code === "ABORT_ERR" || code === "ETIMEDOUT") {
    return new LinkCheckTransportError("DNS_TIMEOUT", "Quá thời hạn phân giải DNS.");
  }
  if (
    code === "ENOTFOUND" ||
    code === "EAI_AGAIN" ||
    code === "ENODATA" ||
    code === "ESERVFAIL" ||
    code === "EAI_FAIL"
  ) {
    return new LinkCheckTransportError("DNS_NOT_FOUND", "Không phân giải được tên miền.");
  }
  return new LinkCheckTransportError("NETWORK_ERROR", "Không thể phân giải tên miền.");
}

function classifyHttpError(error: unknown): LinkCheckTransportError {
  if (error instanceof LinkCheckTransportError) return error;
  const code = getErrorCode(error);
  if (code === "ABORT_ERR" || code === "ETIMEDOUT" || code === "ERR_TIMEOUT") {
    return new LinkCheckTransportError("REQUEST_TIMEOUT", "Hết thời gian chờ kết nối liên kết.");
  }
  if (
    code !== null &&
    (code.startsWith("ERR_TLS_") ||
      code.startsWith("CERT_") ||
      code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
      code === "SELF_SIGNED_CERT_IN_CHAIN" ||
      code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
      code === "ERR_SSL_WRONG_VERSION_NUMBER")
  ) {
    return new LinkCheckTransportError("TLS_ERROR", "Kết nối HTTPS không hợp lệ.");
  }
  return new LinkCheckTransportError("NETWORK_ERROR", "Không thể kết nối tới liên kết.");
}

function getErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) return null;
  const raw = (error as { readonly code?: unknown }).code;
  return typeof raw === "string" ? raw : null;
}

function normalizeHeaders(
  raw: Readonly<Record<string, string | string[] | undefined>>,
): Record<string, string | undefined> {
  const normalized: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(raw)) {
    const lowerKey = key.toLowerCase();
    if (Array.isArray(value)) {
      normalized[lowerKey] = value.join(", ");
    } else {
      normalized[lowerKey] = value;
    }
  }
  return normalized;
}

function isAbortSignalTimeout(signal: AbortSignal): boolean {
  return signal.aborted;
}

/** Tạo transport Node.js có DNS pinning qua socket `lookup` callback và chặn SSRF tầng socket. */
export function createNodeLinkCheckTransport(
  options: NodeLinkCheckTransportOptions = {},
): LinkCheckTransport {
  if (
    process.env.NODE_ENV === "production" &&
    (options.tlsOptions !== undefined || options.isAllowedIp !== undefined)
  ) {
    throw new Error(
      "Tùy chọn tlsOptions và isAllowedIp chỉ được phép dùng trong môi trường kiểm thử.",
    );
  }

  const dnsLookup =
    options.dnsLookup ??
    ((hostname: string, opts: { readonly all: true; readonly verbatim: true }) =>
      nodeDnsLookup(hostname, opts));
  const httpsRequest = options.httpsRequest ?? https.request;
  const isAllowedIp = options.isAllowedIp ?? ((ip: string) => !isBlockedSsrfIp(ip));

  return {
    async resolveDns(hostname, signal): Promise<readonly DnsResolvedAddress[]> {
      if (isAbortSignalTimeout(signal)) {
        throw new LinkCheckTransportError("DNS_TIMEOUT", "Quá thời hạn kiểm tra liên kết.");
      }
      try {
        const records = await new Promise<readonly LookupAddress[]>((resolve, reject) => {
          const onAbort = () =>
            reject(new LinkCheckTransportError("DNS_TIMEOUT", "Quá thời hạn phân giải DNS."));
          signal.addEventListener("abort", onAbort, { once: true });
          dnsLookup(hostname, { all: true, verbatim: true }).then(
            (res) => {
              signal.removeEventListener("abort", onAbort);
              resolve(res);
            },
            (err: unknown) => {
              signal.removeEventListener("abort", onAbort);
              reject(classifyDnsError(err));
            },
          );
        });
        return records.map((entry) => ({
          address: entry.address,
          family: entry.family === 6 ? 6 : 4,
        }));
      } catch (error) {
        if (error instanceof LinkCheckTransportError) throw error;
        throw classifyDnsError(error);
      }
    },

    async request(input: LinkTransportRequest): Promise<LinkTransportResponse> {
      const parsed = new URL(input.url);
      if (parsed.protocol !== "https:") {
        throw new LinkCheckTransportError("SSRF_IP_BLOCKED", "Chỉ cho phép giao thức HTTPS.");
      }

      const ipFamily = isIP(input.pinnedIp);
      if (ipFamily !== input.family || !isAllowedIp(input.pinnedIp)) {
        throw new LinkCheckTransportError(
          "SSRF_IP_BLOCKED",
          "Địa chỉ IP đích bị chặn bởi chính sách SSRF.",
        );
      }

      return new Promise<LinkTransportResponse>((resolve, reject) => {
        let settled = false;
        let cappedEarly = false;

        const finishResolve = (value: LinkTransportResponse) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(value);
        };

        const finishReject = (error: LinkCheckTransportError) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(error);
        };

        const pinnedLookup: https.RequestOptions["lookup"] = (_host, lookupOpts, callback) => {
          if (typeof lookupOpts === "object" && lookupOpts !== null && lookupOpts.all) {
            callback(null, [{ address: input.pinnedIp, family: input.family }]);
            return;
          }
          callback(null, input.pinnedIp, input.family);
        };

        const requestOptions: https.RequestOptions & { autoSelectFamily?: boolean } = {
          method: "GET",
          agent: false,
          servername: input.host,
          family: input.family,
          autoSelectFamily: false,
          lookup: pinnedLookup,
          timeout: input.timeoutMs,
          headers: {
            "user-agent": DEFAULT_USER_AGENT,
            accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
          },
          ...options.tlsOptions,
          rejectUnauthorized: true,
        };

        const req = httpsRequest(parsed, requestOptions);

        const onAbort = () => {
          const reason =
            input.signal.reason instanceof LinkCheckTransportError
              ? input.signal.reason
              : new LinkCheckTransportError("REQUEST_TIMEOUT", "Quá thời hạn kiểm tra liên kết.");
          req.destroy(reason);
        };

        const cleanup = () => {
          input.signal.removeEventListener("abort", onAbort);
        };

        if (input.signal.aborted) {
          onAbort();
          finishReject(
            new LinkCheckTransportError("REQUEST_TIMEOUT", "Quá thời hạn kiểm tra liên kết."),
          );
          return;
        }
        input.signal.addEventListener("abort", onAbort, { once: true });

        const verifySocketRemoteAddress = (socket: { readonly remoteAddress?: string }) => {
          const remoteAddress = socket.remoteAddress;
          if (remoteAddress === undefined || !isAllowedIp(remoteAddress)) {
            req.destroy(
              new LinkCheckTransportError(
                "SSRF_IP_BLOCKED",
                "Địa chỉ socket kết nối thực tế bị chặn bởi chính sách SSRF.",
              ),
            );
          }
        };

        req.on("socket", (socket) => {
          if (!socket.connecting && socket.remoteAddress !== undefined) {
            verifySocketRemoteAddress(socket);
          }
          socket.on("connect", () => {
            verifySocketRemoteAddress(socket);
          });
        });

        req.on("timeout", () => {
          req.destroy(
            new LinkCheckTransportError("REQUEST_TIMEOUT", "Quá thời hạn kiểm tra liên kết."),
          );
        });

        req.on("error", (err) => {
          if (cappedEarly) return;
          finishReject(classifyHttpError(err));
        });

        req.on("response", (res) => {
          const status = res.statusCode ?? 0;
          const headers = normalizeHeaders(res.headers);
          const chunks: Buffer[] = [];
          let totalBytes = 0;

          const finalizeBody = () => {
            const bodyText = Buffer.concat(chunks, totalBytes).toString("utf8");
            finishResolve({ status, headers, bodyText, truncated: cappedEarly });
          };

          res.on("data", (chunk: Buffer | string) => {
            if (settled || cappedEarly) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            if (buf.length === 0) return;

            const remaining = input.maxBytes - totalBytes;
            if (buf.length > remaining) {
              if (remaining > 0) {
                chunks.push(buf.subarray(0, remaining));
                totalBytes += remaining;
              }
              cappedEarly = true;
              res.destroy();
              finalizeBody();
              return;
            }

            chunks.push(buf);
            totalBytes += buf.length;
          });

          res.on("end", () => {
            if (!settled && !cappedEarly) {
              finalizeBody();
            }
          });

          res.on("close", () => {
            if (!settled && cappedEarly) {
              finalizeBody();
            }
          });

          res.on("error", (err) => {
            if (cappedEarly) {
              finalizeBody();
              return;
            }
            finishReject(classifyHttpError(err));
          });
        });

        req.end();
      });
    },
  };
}

export interface VerifySubmissionLinkNodeOptions extends VerifySubmissionLinkOptions {
  readonly transport?: NodeLinkCheckTransportOptions;
}

/** Hàm tiện ích dùng trực tiếp ở `apps/web` (T-058) và `apps/worker` (T-088). */
export async function verifySubmissionLinkWithNode(
  rawUrl: string,
  options: VerifySubmissionLinkNodeOptions = {},
): Promise<SubmissionLinkVerificationResult> {
  const { transport: transportOptions, ...verifyOptions } = options;
  const transport = createNodeLinkCheckTransport(transportOptions);
  return verifySubmissionLink(rawUrl, transport, verifyOptions);
}
