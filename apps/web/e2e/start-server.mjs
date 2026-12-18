import { cpSync, existsSync } from "node:fs";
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
