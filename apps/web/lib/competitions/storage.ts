import { createHash, createHmac } from "node:crypto";

import { ConfigError } from "@ud-nexus/core";

const EMPTY_PAYLOAD_HASH = createHash("sha256").update("").digest("hex");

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
  const endpoint = env.S3_ENDPOINT?.trim();
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim();
  const bucket = env.S3_BUCKET?.trim();

  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) {
    throw new ConfigError(
      "Thiếu cấu hình kho tệp S3/MinIO (S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_BUCKET).",
      "Đặt đầy đủ biến S3_* trong .env hoặc Docker Compose trước khi tải tệp.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new ConfigError(
      `S3_ENDPOINT="${endpoint}" không phải URL hợp lệ.`,
      "Đặt S3_ENDPOINT dạng http(s)://host[:port].",
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConfigError(
      "S3_ENDPOINT phải bắt đầu bằng http:// hoặc https://.",
      "Đặt S3_ENDPOINT dạng http(s)://host[:port].",
    );
  }

  const region = env.S3_REGION?.trim() || "us-east-1";
  const forcePathStyle = env.S3_FORCE_PATH_STYLE?.trim().toLowerCase() !== "false";

  return {
    endpoint: endpoint.replace(/\/+$/, ""),
    region,
    accessKeyId,
    secretAccessKey,
    bucket,
    forcePathStyle,
  };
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

/** Đọc nội dung của đối tượng riêng tư bằng chữ ký AWS SigV4. */
export async function readS3Object(
  key: string,
  {
    config = readS3StorageConfig(process.env),
    now = new Date(),
    fetchImpl = fetch,
    cache,
    redirect,
    range,
    signal,
  }: Pick<RequestInit, "cache" | "redirect" | "signal"> & {
    config?: S3StorageConfig;
    now?: Date;
    fetchImpl?: typeof fetch;
    range?: string;
  },
): Promise<Response> {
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
    `x-amz-content-sha256:${EMPTY_PAYLOAD_HASH}`,
    `x-amz-date:${amzDate}`,
  ].join("\n");
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";

  const canonicalRequest = [
    "GET",
    canonicalUri,
    "",
    `${canonicalHeaders}\n`,
    signedHeaders,
    EMPTY_PAYLOAD_HASH,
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

  return fetchImpl(requestUrl, {
    method: "GET",
    ...(cache === undefined ? {} : { cache }),
    ...(redirect === undefined ? {} : { redirect }),
    ...(signal === undefined ? {} : { signal }),
    headers: {
      "x-amz-content-sha256": EMPTY_PAYLOAD_HASH,
      "x-amz-date": amzDate,
      Authorization: authorization,
      ...(range === undefined ? {} : { Range: range }),
    },
  });
}

/** Tải tệp. Trả `null` nếu đối tượng không tồn tại (404). */
export async function getS3ObjectBytes(
  key: string,
  config?: S3StorageConfig,
  now?: Date,
  fetchImpl?: typeof fetch,
): Promise<Uint8Array | null> {
  const response = await readS3Object(key, { config, now, fetchImpl });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`Không thể đọc tệp từ kho lưu trữ (HTTP ${response.status}).`);
  }

  return new Uint8Array(await response.arrayBuffer());
}

async function requestS3Object(
  method: "PUT" | "DELETE",
  key: string,
  bytes: Uint8Array | null,
  contentType: string | null,
  config: S3StorageConfig,
  now: Date,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const payloadHash =
    bytes === null ? EMPTY_PAYLOAD_HASH : createHash("sha256").update(bytes).digest("hex");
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
  const resolvedContentType = bytes === null ? null : (contentType ?? "application/octet-stream");
  const canonicalHeaders = [
    ...(resolvedContentType === null ? [] : [`content-type:${resolvedContentType}`]),
    `host:${host}`,
    `x-amz-content-sha256:${payloadHash}`,
    `x-amz-date:${amzDate}`,
  ].join("\n");
  const signedHeaders =
    resolvedContentType === null
      ? "host;x-amz-content-sha256;x-amz-date"
      : "content-type;host;x-amz-content-sha256;x-amz-date";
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
  return fetchImpl(requestUrl, {
    method,
    headers: {
      ...(resolvedContentType === null ? {} : { "content-type": resolvedContentType }),
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      Authorization: authorization,
    },
    ...(bytes === null ? {} : { body: Buffer.from(bytes) }),
  });
}

/** Ghi đối tượng riêng tư với MIME type tùy chọn bằng cấu hình S3/MinIO dùng chung. */
export async function putS3Object(
  key: string,
  bytes: Uint8Array,
  contentType: string,
  config: S3StorageConfig = readS3StorageConfig(process.env),
  now: Date = new Date(),
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const response = await requestS3Object("PUT", key, bytes, contentType, config, now, fetchImpl);
  if (!response.ok) throw new Error(`Không thể tải tệp lên kho lưu trữ (HTTP ${response.status}).`);
}

/** Writes a private PDF object using the same S3/MinIO signing configuration as API-18. */
export async function putS3PdfObject(
  key: string,
  bytes: Uint8Array,
  config: S3StorageConfig = readS3StorageConfig(process.env),
  now: Date = new Date(),
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  await putS3Object(key, bytes, "application/pdf", config, now, fetchImpl);
}

/** Deletes one private object after its database reference has been replaced or removed. */
export async function deleteS3Object(
  key: string,
  config: S3StorageConfig = readS3StorageConfig(process.env),
  now: Date = new Date(),
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const response = await requestS3Object("DELETE", key, null, null, config, now, fetchImpl);
  if (!response.ok && response.status !== 404)
    throw new Error(`Không thể xóa tệp khỏi kho lưu trữ (HTTP ${response.status}).`);
}
