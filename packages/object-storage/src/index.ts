import { createHash, createHmac } from "node:crypto";

import { ConfigError, readPort } from "@ud-nexus/core";

const EMPTY_PAYLOAD_HASH = createHash("sha256").update("").digest("hex");
const REQUEST_TIMEOUT_MS = 12_000;
const AWS_S3_REGIONAL_HOST =
  /^s3(?:\.dualstack)?[.-]([a-z]{2}(?:-[a-z0-9]+)+-\d+)\.amazonaws\.com(?:\.cn)?$/;

export interface ObjectStorage {
  put(key: string, bytes: Uint8Array<ArrayBuffer>, contentType: string): Promise<void>;
  get(key: string): Promise<ReadableStream<Uint8Array>>;
  delete(key: string): Promise<void>;
}

export class ObjectStorageError extends Error {
  constructor(readonly status: number) {
    super(`Kho S3 trả HTTP ${status}.`);
    this.name = "ObjectStorageError";
  }
}

export interface S3StorageConfig {
  readonly endpoint: string;
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly bucket: string;
  readonly forcePathStyle: boolean;
}

/**
 * Đọc cấu hình S3/MinIO từ biến môi trường khi cần lần đầu, tránh làm lỗi `next build`.
 */
export function readS3StorageConfig(
  env: Readonly<Record<string, string | undefined>>,
): S3StorageConfig {
  const endpoint =
    env.S3_ENDPOINT?.trim() || `http://localhost:${readPort(env, "MINIO_API_PORT", 9000)}`;
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim();
  const bucket = env.S3_BUCKET?.trim();

  if (!accessKeyId || !secretAccessKey || !bucket) {
    throw new ConfigError(
      "Thiếu cấu hình kho tệp S3/MinIO (S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_BUCKET).",
      "Đặt đầy đủ biến S3_* trong .env hoặc Docker Compose trước khi tải tệp.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new ConfigError(
      "S3_ENDPOINT không phải URL hợp lệ.",
      "Đặt S3_ENDPOINT dạng http(s)://host[:port].",
    );
  }
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new ConfigError(
      "S3_ENDPOINT phải dùng HTTP(S) và không chứa thông tin đăng nhập, query hoặc fragment.",
      "Đặt S3_ENDPOINT dạng http(s)://host[:port].",
    );
  }

  const region = env.S3_REGION?.trim() || defaultSigningRegion(parsed.hostname);
  const forcePathStyle = env.S3_FORCE_PATH_STYLE?.trim().toLowerCase() !== "false";

  return {
    endpoint: parsed.href.replace(/\/+$/, ""),
    region,
    accessKeyId,
    secretAccessKey,
    bucket,
    forcePathStyle,
  };
}

function defaultSigningRegion(hostname: string): string {
  if (hostname.endsWith(".r2.cloudflarestorage.com")) return "auto";
  return AWS_S3_REGIONAL_HOST.exec(hostname)?.[1] ?? "us-east-1";
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function sha256Hex(data: string): string {
  return createHash("sha256").update(data, "utf8").digest("hex");
}

/**
 * Mã hóa một đoạn đường dẫn (path segment) theo đúng RFC 3986 cho AWS SigV4:
 * `encodeURIComponent` cộng thêm 5 ký tự `! ' ( ) *` sang `%XX` viết hoa.
 */
export function encodeRfc3986Segment(segment: string): string {
  return encodeURIComponent(segment).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Chuẩn hóa và mã hóa `objectKey` đúng 1 lần theo từng đoạn, bỏ `/` dư ở đầu và giữ `/` phân cách.
 */
export function encodeObjectKey(key: string): string {
  return key
    .replace(/^\/+/, "")
    .split("/")
    .map((segment) => encodeRfc3986Segment(segment))
    .join("/");
}

function formatAmzDate(now: Date): { readonly amzDate: string; readonly dateStamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

/**
 * Tải tệp từ kho S3/MinIO bằng chữ ký AWS SigV4. Trả `null` nếu đối tượng không tồn tại (404).
 */
export async function getS3ObjectBytes(
  key: string,
  config: S3StorageConfig = readS3StorageConfig(process.env),
  now: Date = new Date(),
  fetchImpl: typeof fetch = fetch,
): Promise<Uint8Array | null> {
  const response = await requestObject("GET", key, config, now, fetchImpl);
  if (response.status === 404) {
    await response.body?.cancel();
    return null;
  }
  await assertObjectResponse(response);
  return new Uint8Array(await response.arrayBuffer());
}

export function createObjectStorage(env = process.env): ObjectStorage {
  const config = readS3StorageConfig(env);
  return {
    async put(key, bytes, contentType) {
      const response = await requestObject("PUT", key, config, new Date(), fetch, {
        bytes,
        contentType,
      });
      await assertObjectResponse(response);
      await response.body?.cancel();
    },
    async get(key) {
      const response = await requestObject("GET", key, config, new Date(), fetch);
      await assertObjectResponse(response);
      if (!response.body) throw new Error("Kho S3 trả phản hồi không có nội dung.");
      return response.body;
    },
    async delete(key) {
      const response = await requestObject("DELETE", key, config, new Date(), fetch);
      await assertObjectResponse(response);
      await response.body?.cancel();
    },
  };
}

async function assertObjectResponse(response: Response) {
  if (response.ok) return;
  await response.body?.cancel().catch(() => {});
  throw new ObjectStorageError(response.status);
}

async function requestObject(
  method: "GET" | "PUT" | "DELETE",
  key: string,
  config: S3StorageConfig,
  now: Date,
  fetchImpl: typeof fetch,
  object?: { bytes: Uint8Array<ArrayBuffer>; contentType: string },
): Promise<Response> {
  const payloadHash =
    object === undefined
      ? EMPTY_PAYLOAD_HASH
      : createHash("sha256").update(object.bytes).digest("hex");
  const encodedKey = encodeObjectKey(key);
  const encodedBucket = encodeRfc3986Segment(config.bucket);
  const endpointUrl = new URL(config.endpoint);
  const basePath = endpointUrl.pathname.replace(/\/+$/, "");

  const canonicalUri = config.forcePathStyle
    ? `${basePath}/${encodedBucket}/${encodedKey}`
    : `${basePath}/${encodedKey}`;
  const host = config.forcePathStyle ? endpointUrl.host : `${encodedBucket}.${endpointUrl.host}`;
  const requestUrl = `${endpointUrl.protocol}//${host}${canonicalUri}`;

  const { amzDate, dateStamp } = formatAmzDate(now);
  const canonicalHeaders = [
    `host:${host}`,
    `x-amz-content-sha256:${payloadHash}`,
    `x-amz-date:${amzDate}`,
  ].join("\n");
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";

  const canonicalRequest = [
    method,
    canonicalUri,
    "",
    `${canonicalHeaders}\n`,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, config.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const request: RequestInit & { cache: "no-store" } = {
    method,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      Authorization: authorization,
      ...(object === undefined ? {} : { "Content-Type": object.contentType }),
    },
    ...(object === undefined ? {} : { body: object.bytes }),
  };
  return fetchImpl(requestUrl, request);
}
