import { cpSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Bản build standalone không chứa tài nguyên static/public; chỉ chuẩn bị bản sao cho E2E.
const webRoot = new URL("../", import.meta.url);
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
