// Smoke test Docker Compose (T-009): build image, dựng toàn bộ stack trong project Compose riêng
// với cổng trống ngẫu nhiên, kiểm tra từng dịch vụ rồi xóa sạch (container, volume, mạng).
// Không đụng tới stack dev đang chạy. Cần Docker đang chạy; lần đầu mất vài phút để build.
// Đã chạy với Docker Compose v5.1; `up --wait` cần bản coi minio-init thoát mã 0 là thành công.
//   node --test scripts/docker/compose-smoke.test.mjs
// Đặt KEEP_SMOKE_STACK=1 để giữ stack lại sau khi chạy mà xem lỗi.
// SMOKE_COMPOSE_FILES: tệp Compose ghép thêm sau docker-compose.yml, cách nhau bằng dấu phẩy
// (CI ghép .github/compose-cache.yml để đọc cache build, thêm compose-cache-write.yml khi push để ghi, #233).
// Nếu tiến trình bị giết cứng, tìm stack còn sót bằng `docker compose ls --all --filter name=ud-nexus-smoke`
// rồi xóa bằng `docker compose -p <tên> down --volumes`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { after, before, describe, test } from "node:test";

import {
  HOST_PORT_VARS,
  REPO_ROOT,
  cleanEnv,
  cleanupTempEnvFiles,
  composeRunner,
  freePorts,
  mustSucceed,
  parseComposePs,
  readEnvExample,
  readNodeVersion,
  run,
  sendSmtp,
  waitFor,
  writeEnvFile,
} from "./lib.mjs";

const PROJECT = `ud-nexus-smoke-${process.pid}`;
const BUILD_TIMEOUT_MS = 15 * 60_000;
const HTTP_TIMEOUT_MS = 10_000;
const TEST = { timeout: 60_000 };
const APP_SERVICES = ["web", "realtime", "worker"];
const LONG_RUNNING = ["postgres", "redis", "minio", "mailpit", "clamav", ...APP_SERVICES];
const KEEP_STACK = process.env.KEEP_SMOKE_STACK === "1";
const COMPOSE_FILES = [
  "docker-compose.yml",
  ...(process.env.SMOKE_COMPOSE_FILES ?? "").split(",").map((file) => file.trim()).filter(Boolean),
];

let env;
let envFile;
let compose;
/** Tệp .env giả mà test .dockerignore đang đặt tạm, để dọn cả khi bị Ctrl+C. */
const plantedFiles = new Set();

const url = (portVar, pathname = "/") => `http://127.0.0.1:${env[portVar]}${pathname}`;
const get = (portVar, pathname) =>
  fetch(url(portVar, pathname), { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });

/** Ctrl+C hoặc SIGTERM: node:test không chạy hook after, nên tự dọn đồng bộ rồi thoát. */
function cleanupOnSignal(signal) {
  for (const file of plantedFiles) rmSync(file, { force: true });
  if (envFile && !KEEP_STACK) {
    spawnSync(
      "docker",
      ["compose", "-p", PROJECT, "-f", "docker-compose.yml", "--env-file", envFile,
        "down", "--volumes", "--remove-orphans"],
      { cwd: REPO_ROOT, env: cleanEnv(), stdio: "inherit", windowsHide: true },
    );
  }
  cleanupTempEnvFiles();
  process.kill(process.pid, signal);
}

before(async () => {
  process.once("SIGINT", cleanupOnSignal);
  process.once("SIGTERM", cleanupOnSignal);

  const free = await freePorts(HOST_PORT_VARS.length);
  const overrides = Object.fromEntries(HOST_PORT_VARS.map((name, i) => [name, String(free[i])]));
  overrides.OTP_HMAC_SECRET = randomUUID();
  env = { ...Object.fromEntries(readEnvExample()), ...overrides };
  envFile = writeEnvFile(overrides);
  compose = composeRunner({ project: PROJECT, envFile, files: COMPOSE_FILES });

  await mustSucceed(
    compose(["up", "--build", "--detach", "--wait", "--wait-timeout", "240"], {
      timeoutMs: BUILD_TIMEOUT_MS,
    }),
  );
}, { timeout: BUILD_TIMEOUT_MS + 60_000 });

after(async () => {
  if (!compose || KEEP_STACK) return;
  const result = await compose(["down", "--volumes", "--remove-orphans"], { timeoutMs: 180_000 });
  cleanupTempEnvFiles();
  if (result.code !== 0) {
    throw new Error(
      `Không xóa được stack ${PROJECT} (mã ${result.code}). Tự xóa bằng ` +
        `"docker compose -p ${PROJECT} down --volumes".\n${result.stderr}`,
    );
  }
}, { timeout: 200_000 });

describe("toàn bộ stack khởi động", () => {
  test("các dịch vụ chạy lâu đều healthy, minio-init tạo bucket rồi thoát mã 0", TEST, async () => {
    const { stdout } = await mustSucceed(compose(["ps", "--all", "--format", "json"]));
    const containers = parseComposePs(stdout);
    const byService = Object.fromEntries(containers.map((c) => [c.Service, c]));

    for (const name of LONG_RUNNING) {
      assert.equal(byService[name]?.State, "running", `${name} không chạy`);
      assert.equal(byService[name]?.Health, "healthy", `${name} chưa healthy`);
    }
    assert.equal(byService["minio-init"]?.State, "exited");
    assert.equal(byService["minio-init"]?.ExitCode, 0);
  });

  test("Web trả HTTP 200", TEST, async () => {
    const response = await get("WEB_PORT", "/");
    assert.equal(response.status, 200);
  });

  test("Web phục vụ logo SVG từ thư mục public", TEST, async () => {
    const logo = await get("WEB_PORT", "/ud-nexus.svg");
    assert.equal(logo.status, 200);
    assert.match(logo.headers.get("content-type") ?? "", /^image\/svg\+xml/i);
    assert.match(await logo.text(), /<svg\b/);
  });

  test("Realtime trả health check và bắt tay Socket.IO", TEST, async () => {
    const health = await get("REALTIME_PORT", "/health/live");
    assert.deepEqual(await health.json(), { status: "ok" });

    const target = url("REALTIME_PORT", "/socket.io/?EIO=4&transport=websocket");
    const socket = new WebSocket(target.replace(/^http/, "ws"));
    try {
      const opened = await new Promise((resolve, reject) => {
        socket.addEventListener("message", (event) => resolve(event.data), { once: true });
        socket.addEventListener("error", () => reject(new Error("Không mở được WebSocket")));
        AbortSignal.timeout(HTTP_TIMEOUT_MS).addEventListener("abort", () =>
          reject(new Error("Realtime không trả khung mở phiên")),
        );
      });
      assert.match(opened, /"sid":/);
    } finally {
      socket.close();
    }
  });

  test("Worker trả health check", TEST, async () => {
    const health = await get("WORKER_HEALTH_PORT", "/health/live");
    assert.deepEqual(await health.json(), { status: "ok" });
  });
});

describe("hạ tầng", () => {
  // Kết nối qua TCP tới service postgres để buộc kiểm mật khẩu như app; socket Unix trong
  // container và 127.0.0.1 được image tin cậy nên không kiểm mật khẩu.
  const psql = (password) =>
    compose([
      "exec", "-T", "-e", `PGPASSWORD=${password}`, "postgres",
      "psql", "-h", "postgres", "-U", env.POSTGRES_USER, "-d", env.POSTGRES_DB, "-tAc", "select 1",
    ]);

  test("PostgreSQL nhận đúng mật khẩu trong .env qua mạng và từ chối mật khẩu sai", TEST, async () => {
    const ok = await mustSucceed(psql(env.POSTGRES_PASSWORD));
    assert.equal(ok.stdout.trim(), "1");

    const wrong = await psql(`${env.POSTGRES_PASSWORD}-sai`);
    assert.notEqual(wrong.code, 0);
    assert.match(wrong.stderr, /password authentication failed/);
  });

  test("Redis đặt maxmemory-policy noeviction cho BullMQ", TEST, async () => {
    const { stdout } = await mustSucceed(
      compose(["exec", "-T", "redis", "redis-cli", "config", "get", "maxmemory-policy"]),
    );
    assert.match(stdout, /noeviction/);
  });

  test("MinIO có bucket S3_BUCKET và mở API trên cổng MINIO_API_PORT", TEST, async () => {
    await mustSucceed(compose(["exec", "-T", "minio", "mc", "stat", `local/${env.S3_BUCKET}`]));

    const health = await get("MINIO_API_PORT", "/minio/health/live");
    assert.equal(health.status, 200);
  });

  test("T-084: ClamAV nhận tệp sạch và phát hiện EICAR với giới hạn 3 GiB", TEST, async () => {
    const { stdout: containerId } = await mustSucceed(compose(["ps", "--quiet", "clamav"]));
    const { stdout: limits } = await mustSucceed(
      run("docker", ["inspect", "--format", "{{.HostConfig.Memory}} {{.State.OOMKilled}}", containerId.trim()]),
    );
    assert.equal(limits.trim(), `${3 * 1024 ** 3} false`);
    const scan = (input) => compose(["exec", "-T", "clamav", "clamdscan", "--stream", "-"], { input });
    const clean = await mustSucceed(scan("Nội dung kiểm thử T-084.\n"));
    assert.match(clean.stdout, /: OK/);
    const eicar = Buffer.from(
      "WDVPIVAlQEFQWzRcUFpYNTQoUF4pN0NDKTd9JEVJQ0FSLVNUQU5EQVJELUFOVElWSVJVUy1URVNULUZJTEUhJEgrSCo=",
      "base64",
    );
    const infected = await scan(eicar);
    assert.equal(infected.code, 1);
    assert.match(infected.stdout, /EICAR.* FOUND/i);
  });

  test("API-86: container web gọi được clamd để quét thể lệ PDF", TEST, async () => {
    const ping = [
      'const { RULES_PDF_CLAMAV_HOST: host, RULES_PDF_CLAMAV_PORT: port } = process.env;',
      'const socket = require("node:net").connect({ host, port }, () => socket.write("nPING\\n"));',
      'socket.setTimeout(5000, () => socket.destroy(new Error("clamd không trả lời")));',
      'socket.on("data", (reply) => process.stdout.write(reply));',
    ].join("\n");
    const { stdout } = await mustSucceed(compose(["exec", "-T", "web", "node", "-e", ping]));
    assert.equal(stdout.trim(), "PONG");
  });
});

describe("Mailpit nhận thư", () => {
  async function findMessage(subject) {
    return waitFor(
      async () => {
        const response = await get("MAILPIT_UI_PORT", "/api/v1/messages");
        const { messages } = await response.json();
        return messages.find((message) => message.Subject === subject);
      },
      { what: `thư "${subject}" xuất hiện trong Mailpit` },
    );
  }

  test("thư gửi từ máy tới SMTP_PORT hiện trong hộp thư ở MAILPIT_UI_PORT", TEST, async () => {
    const subject = `T-009 host ${randomUUID()}`;
    await sendSmtp(net, "127.0.0.1", Number(env.SMTP_PORT), {
      from: "no-reply@ud-nexus.local",
      to: "sv@ud-nexus.local",
      subject,
    });

    const message = await findMessage(subject);
    assert.equal(message.To[0].Address, "sv@ud-nexus.local");
  });

  test("app trong container gửi được thư bằng SMTP_HOST/SMTP_PORT mà Compose cấp", TEST, async () => {
    const subject = `T-009 worker ${randomUUID()}`;
    const script = `(${sendSmtp.toString()})(require("node:net"), process.env.SMTP_HOST,
      Number(process.env.SMTP_PORT), { from: "no-reply@ud-nexus.local", to: "tv1@ud-nexus.local",
      subject: ${JSON.stringify(subject)} }).then(() => process.exit(0), (e) => {
      console.error(e); process.exit(1); });`;

    await mustSucceed(compose(["exec", "-T", "worker", "node", "-e", script]));

    await findMessage(subject);
  });
});

describe("app dừng sớm khi thiếu cấu hình", () => {
  test("Realtime chạy production mà thiếu WEB_ORIGIN thì thoát mã 1 kèm cách khắc phục", TEST, async () => {
    const result = await compose(
      ["run", "--rm", "--no-deps", "-e", "WEB_ORIGIN=", "realtime"],
      { timeoutMs: 60_000 },
    );

    assert.equal(result.code, 1);
    assert.match(result.stdout + result.stderr, /Thiếu WEB_ORIGIN/);
    assert.match(result.stdout + result.stderr, /Cách khắc phục/);
  });
});

describe(".dockerignore", () => {
  test("không đưa .env của bất kỳ thư mục nào vào build context, chỉ giữ .env.example", { timeout: 360_000 }, async () => {
    // Đặt tạm tệp .env giả ở gốc và trong app (tên riêng, đã nằm trong .gitignore), rồi build một
    // image chỉ liệt kê những tệp .env* mà Docker nhận được. Không ghi đè tệp người dùng đã có.
    const candidates = [".env.smoke-test", "apps/web/.env.smoke-test", "apps/worker/.env"]
      .map((file) => path.join(REPO_ROOT, file))
      .filter((file) => !existsSync(file));
    assert.ok(
      candidates.length > 0,
      "Cả ba tệp thử đã tồn tại nên không kiểm tra được. Tệp nào có nội dung SMOKE_SECRET là do lần chạy trước để lại, xóa tệp đó rồi chạy lại.",
    );

    try {
      for (const file of candidates) {
        plantedFiles.add(file);
        writeFileSync(file, "SMOKE_SECRET=must-not-leak\n");
      }
      const dockerfile = [
        `FROM node:${readNodeVersion()}-bookworm-slim`,
        `COPY . /ctx`,
        `RUN find /ctx -name ".env*" -not -path "*/node_modules/*" | sort`,
      ].join("\n");
      const { stderr } = await mustSucceed(
        run("docker", ["build", "--no-cache", "--progress=plain", "-f", "-", "."], {
          input: dockerfile,
          timeoutMs: 300_000,
        }),
      );
      const found = [...stderr.matchAll(/\/ctx\/\S*\.env\S*/g)].map((match) => match[0]);

      assert.deepEqual([...new Set(found)], ["/ctx/.env.example"]);
    } finally {
      for (const file of plantedFiles) rmSync(file, { force: true });
      plantedFiles.clear();
    }
  });
});
