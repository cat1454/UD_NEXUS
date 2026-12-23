import { cpSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

// Bản build standalone không chứa tài nguyên static/public; chỉ chuẩn bị bản sao cho E2E.
const webRoot = new URL("../", import.meta.url);
const runtimeEnv = process.env;
const rootEnv = new URL("../../.env", webRoot);
if (existsSync(rootEnv) && !runtimeEnv.DATABASE_URL) {
  process.loadEnvFile(fileURLToPath(rootEnv));
}
if (runtimeEnv["PORT"]) {
  const host = runtimeEnv["HOSTNAME"] ?? "127.0.0.1";
  runtimeEnv["WEB_ORIGIN"] = `http://${host}:${runtimeEnv["PORT"]}`;
}
runtimeEnv["DEV_LOGIN_ENABLED"] ??= "true";

// CI E2E không dựng container MinIO: khi chưa có cấu hình S3, bật kho S3 nội bộ trong bộ nhớ
// để các luồng tải lên/tải xuống tệp (như API-142, API-155) chạy xuyên suốt qua Route Handler thật.
if (!runtimeEnv["S3_ENDPOINT"] && !runtimeEnv["S3_ACCESS_KEY_ID"]) {
  const objects = new Map();
  const s3Server = createServer((req, res) => {
    const key = req.url ?? "/";
    if (req.method === "PUT") {
      const chunks = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        objects.set(key, {
          bytes: Buffer.concat(chunks),
          contentType: req.headers["content-type"] ?? "application/octet-stream",
        });
        res.writeHead(200).end();
      });
      return;
    }
    if (req.method === "GET") {
      const found = objects.get(key);
      if (!found) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        "Content-Type": found.contentType,
        "Content-Length": String(found.bytes.byteLength),
      });
      res.end(found.bytes);
      return;
    }
    if (req.method === "DELETE") {
      objects.delete(key);
      res.writeHead(204).end();
      return;
    }
    res.writeHead(405).end();
  });
  await new Promise((resolve) => s3Server.listen(0, "127.0.0.1", resolve));
  const addr = s3Server.address();
  if (addr && typeof addr === "object") {
    runtimeEnv["S3_ENDPOINT"] = `http://127.0.0.1:${addr.port}`;
    runtimeEnv["S3_ACCESS_KEY_ID"] = "e2e-memory-s3";
    runtimeEnv["S3_SECRET_ACCESS_KEY"] = "e2e-memory-s3-secret";
    runtimeEnv["S3_BUCKET"] = "udnexus-e2e";
    runtimeEnv["S3_REGION"] = "us-east-1";
    runtimeEnv["S3_FORCE_PATH_STYLE"] = "true";
  }
  s3Server.unref();
}

const standaloneRoot = new URL(".next/standalone/apps/web/", webRoot);
cpSync(
  fileURLToPath(new URL(".next/static/", webRoot)),
  fileURLToPath(new URL(".next/static/", standaloneRoot)),
  { recursive: true },
);
const publicRoot = new URL("public/", webRoot);
if (existsSync(publicRoot)) {
  cpSync(fileURLToPath(publicRoot), fileURLToPath(new URL("public/", standaloneRoot)), {
    recursive: true,
  });
}
await import(new URL("server.js", standaloneRoot).href);
