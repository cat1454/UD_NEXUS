// Công cụ dùng chung cho test Docker Compose (T-009).
// Mỗi lần chạy dùng project Compose, tệp env và cổng riêng, nên không đụng tới stack dev đang chạy
// hay dữ liệu trong volume của người chạy test.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

export const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
export const ENV_EXAMPLE = path.join(REPO_ROOT, ".env.example");

/** Biến mà docker-compose.yml bắt buộc (dạng ${TEN:?...}). */
export const REQUIRED_VARS = [
  "POSTGRES_USER",
  "POSTGRES_PASSWORD",
  "POSTGRES_DB",
  "MINIO_ROOT_USER",
  "MINIO_ROOT_PASSWORD",
  "S3_BUCKET",
  "MAIL_FROM",
];

/** Biến cổng trên máy; test thay bằng cổng trống để không trùng dịch vụ khác. */
export const HOST_PORT_VARS = [
  "POSTGRES_PORT",
  "REDIS_PORT",
  "MINIO_API_PORT",
  "MINIO_CONSOLE_PORT",
  "SMTP_PORT",
  "MAILPIT_UI_PORT",
  "WEB_PORT",
  "REALTIME_PORT",
  "WORKER_HEALTH_PORT",
];

/** Đọc .env.example thành danh sách [tên, giá trị] theo đúng thứ tự, bỏ dòng chú thích. */
export function readEnvExample() {
  return readFileSync(ENV_EXAMPLE, "utf8")
    .split(/\r?\n/)
    .filter((line) => /^[A-Z][A-Z0-9_]*=/.test(line))
    .map((line) => {
      const index = line.indexOf("=");
      return [line.slice(0, index), line.slice(index + 1)];
    });
}

/** Bản Node ghi trong .nvmrc, cùng bản mà Dockerfile dùng làm image gốc. */
export function readNodeVersion() {
  return readFileSync(path.join(REPO_ROOT, ".nvmrc"), "utf8").trim();
}

const tempDirs = [];

/** Xóa các thư mục tạm chứa tệp env mà `writeEnvFile` đã tạo. */
export function cleanupTempEnvFiles() {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

/** Ghi một tệp env tạm và trả về đường dẫn. `overrides` đặt giá trị mới, `null` để xóa biến. */
export function writeEnvFile(overrides = {}, base = readEnvExample()) {
  const entries = new Map(base);
  for (const [name, value] of Object.entries(overrides)) {
    if (value === null) entries.delete(name);
    else entries.set(name, value);
  }
  const dir = mkdtempSync(path.join(tmpdir(), "ud-nexus-compose-"));
  tempDirs.push(dir);
  const file = path.join(dir, ".env");
  const text = [...entries].map(([name, value]) => `${name}=${value}`).join("\n");
  writeFileSync(file, `${text}\n`);
  return file;
}

/**
 * Môi trường cho tiến trình docker: bỏ các biến có trong .env.example (biến trong shell được
 * Compose ưu tiên hơn tệp env) và các biến COMPOSE_* như COMPOSE_PROFILES, COMPOSE_ENV_FILES.
 * So sánh không phân biệt hoa thường vì tên biến môi trường trên Windows như vậy.
 */
export function cleanEnv() {
  const names = new Set(readEnvExample().map(([name]) => name));
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => {
      const upper = name.toUpperCase();
      return !names.has(upper) && !upper.startsWith("COMPOSE_");
    }),
  );
}

/**
 * Chạy lệnh, gom stdout/stderr, không ném lỗi khi mã thoát khác 0.
 * Khi quá thời gian chỉ dừng tiến trình docker; tiến trình con của nó (vd. build) có thể chạy
 * thêm một lúc, `down` trong hook after vẫn dọn được.
 */
export function run(command, args, { input, timeoutMs = 120_000, cwd = REPO_ROOT } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: cleanEnv(), windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Quá ${timeoutMs} ms: ${command} ${args.join(" ")}\n${stderr}`));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    if (input !== undefined) child.stdin.end(input);
  });
}

/**
 * Tạo hàm chạy `docker compose` gắn sẵn project và tệp env. `files` là các tệp Compose ghép theo
 * thứ tự, ví dụ thêm docker-compose.staging.yml (T-048).
 */
export function composeRunner({ project, envFile, files = ["docker-compose.yml"] }) {
  const fileArgs = files.flatMap((file) => ["-f", file]);
  return (args, options) =>
    run("docker", ["compose", "-p", project, ...fileArgs, "--env-file", envFile, ...args], options);
}

/** Như `run` nhưng ném lỗi kèm stderr khi mã thoát khác 0. */
export async function mustSucceed(promise) {
  const result = await promise;
  if (result.code !== 0) {
    throw new Error(`Lệnh thất bại (mã ${result.code}):\n${result.stderr || result.stdout}`);
  }
  return result;
}

/**
 * Đọc `docker compose ps --format json`. Compose từ 2.21 in mỗi container một dòng JSON,
 * bản cũ hơn in một mảng.
 */
export function parseComposePs(stdout) {
  const text = stdout.trim();
  if (text === "") return [];
  if (text.startsWith("[")) return JSON.parse(text);
  return text.split(/\r?\n/).map((line) => JSON.parse(line));
}

/**
 * Xin `count` cổng TCP đang trống trên 127.0.0.1. Cổng được trả lại trước khi Compose dùng nên
 * có thể (rất hiếm) bị tiến trình khác chiếm mất trong khoảng đó; chạy lại test là được.
 */
export async function freePorts(count) {
  const servers = await Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise((resolve, reject) => {
          const server = net.createServer();
          server.once("error", reject);
          server.listen(0, "127.0.0.1", () => resolve(server));
        }),
    ),
  );
  const ports = servers.map((server) => server.address().port);
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  return ports;
}

/**
 * Gửi một thư qua SMTP thuần. Hàm tự chứa (nhận `netModule`) để có thể chuyển nguyên văn vào
 * `node -e` trong container và gửi từ bên trong mạng Docker.
 */
export function sendSmtp(netModule, host, port, { from, to, subject }) {
  return new Promise((resolve, reject) => {
    const socket = netModule.connect(port, host);
    const steps = [
      [null, 220],
      [`EHLO smoke-test`, 250],
      [`MAIL FROM:<${from}>`, 250],
      [`RCPT TO:<${to}>`, 250],
      ["DATA", 354],
      [`From: <${from}>\r\nTo: <${to}>\r\nSubject: ${subject}\r\n\r\nT-009 smoke test\r\n.`, 250],
      ["QUIT", 221],
    ];
    let step = 0;
    let buffer = "";
    socket.setTimeout(10_000, () => socket.destroy(new Error("SMTP quá thời gian chờ")));
    socket.on("error", reject);
    socket.on("close", () => {
      if (step < steps.length) reject(new Error(`SMTP đóng kết nối ở bước ${step}`));
    });
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      // Phản hồi nhiều dòng dùng "250-"; dòng cuối dùng "250 ".
      const lines = buffer.split("\r\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const match = /^(\d{3}) /.exec(line);
        if (!match) continue;
        const expected = steps[step][1];
        if (Number(match[1]) !== expected) {
          socket.destroy(new Error(`SMTP mong đợi ${expected}, nhận "${line}"`));
          return;
        }
        step += 1;
        if (step === steps.length) {
          socket.end();
          resolve();
          return;
        }
        socket.write(`${steps[step][0]}\r\n`);
      }
    });
  });
}

/** Lặp `check` cho tới khi trả về giá trị khác undefined hoặc hết thời gian. */
export async function waitFor(check, { timeoutMs = 15_000, intervalMs = 500, what = "điều kiện" } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value !== undefined) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Hết ${timeoutMs} ms mà chưa đạt ${what}. ${lastError ? String(lastError) : ""}`);
}
