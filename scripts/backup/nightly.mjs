#!/usr/bin/env node
// Sao lưu PostgreSQL hằng đêm (T-113): pg_dump -Fc 17 qua image postgres:17.12-alpine, mã hóa
// AES-256-GCM, kiểm tra rồi mới đổi tên nguyên tử. Cách dùng và cấu hình: docs/project/05-trien-khai.md.
//
//   node nightly.mjs backup  THƯ_MỤC     tạo ud-nexus-<thời điểm>.dump.enc (+ .sha256)
//                                       BACKUP_LABEL=pre-migration|pre-acceptance: không bị tự xóa
//   node nightly.mjs drill   BẢN_SAO     khôi phục vào PostgreSQL 17 dùng một lần, không nối mạng
//   node nightly.mjs restore BẢN_SAO     khôi phục vào CSDL MỚI BACKUP_RESTORE_DB trên máy chủ PG*
//   node nightly.mjs compare CSDL        so bảng, số dòng, ràng buộc của PGDATABASE với CSDL đã khôi phục
//
// Bí mật chỉ đi qua tệp (BACKUP_KEY_FILE, BACKUP_PGPASSWORD_FILE) và biến môi trường của tiến trình
// con, không bao giờ qua tham số dòng lệnh hay log.
import { expiredArchives } from "./retention.mjs";
import { spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, readFileSync, readdirSync, rmSync } from "node:fs";
import { open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as sleep } from "node:timers/promises";

const DEFAULT_IMAGE = "postgres:17.12-alpine";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MIN_DUMP_BYTES = 1024;
const STDERR_TAIL_BYTES = 4096;
const READY_ATTEMPTS = 60;
const READY_DELAY_MS = 500;
const INTERRUPTED_EXIT_CODE = 130;
const ARCHIVE_PATTERN = /^ud-nexus-\d{4}-\d\d-\d\dT\d{9}Z\.dump\.enc$/;
const DB_NAME_PATTERN = /^[a-z][a-z0-9_]{0,62}$/;
const LABELS = ["", "pre-migration", "pre-acceptance"];
const PROJECT_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;

const startedAt = Date.now();
const unfinishedFiles = new Set();
const log = (event, fields = {}) =>
  console.info(JSON.stringify({ ts: new Date().toISOString(), event, ...fields }));

function readConfig(env) {
  const weeks = env.BACKUP_KEEP_WEEKLY ?? "0";
  if (!/^\d+$/.test(weeks)) throw new Error("BACKUP_KEEP_WEEKLY must be a non-negative integer");
  const keepRaw = env.BACKUP_KEEP ?? "0";
  if (!/^\d+$/.test(keepRaw)) throw new Error("BACKUP_KEEP must be a non-negative integer");
  const label = env.BACKUP_LABEL ?? "";
  if (!LABELS.includes(label)) throw new Error("BACKUP_LABEL must be pre-migration or pre-acceptance");
  if (!env.BACKUP_KEY_FILE) throw new Error("BACKUP_KEY_FILE is required");
  const key = readFileSync(env.BACKUP_KEY_FILE);
  if (key.length !== KEY_BYTES) throw new Error("Expected a 32-byte key");
  const password = env.BACKUP_PGPASSWORD_FILE
    ? readFileSync(env.BACKUP_PGPASSWORD_FILE, "utf8").replace(/\r?\n$/, "")
    : "";
  return {
    key,
    password,
    docker: env.BACKUP_DOCKER_BIN || "docker",
    image: env.BACKUP_PG_IMAGE || DEFAULT_IMAGE,
    project: env.BACKUP_PROJECT || "",
    host: env.PGHOST || "",
    port: env.PGPORT || "5432",
    user: env.PGUSER || "",
    database: env.PGDATABASE || "",
    network: env.BACKUP_DOCKER_NETWORK || "",
    keep: Number(keepRaw),
    weeks: Number(weeks),
    label,
    restoreDb: env.BACKUP_RESTORE_DB || "",
  };
}

// Giữ lỗi của tiến trình con nhưng che mật khẩu nếu nó lỡ xuất hiện trong thông báo.
const redact = (cfg, text) => (cfg.password ? text.split(cfg.password).join("***") : text);

function launch(cfg, args, { stdin = false, stdout = false } = {}) {
  const env = { ...process.env };
  if (cfg.password) env.PGPASSWORD = cfg.password;
  const child = spawn(cfg.docker, args, {
    env,
    stdio: [stdin ? "pipe" : "ignore", stdout ? "pipe" : "ignore", "pipe"],
  });
  let tail = "";
  child.stderr.on("data", (chunk) => {
    tail = (tail + chunk).slice(-STDERR_TAIL_BYTES);
  });
  const done = new Promise((resolveDone, reject) => {
    child.on("error", (error) => reject(new Error(`cannot start ${cfg.docker}: ${error.message}`)));
    child.on("close", (code, signal) => {
      if (code === 0) return resolveDone();
      const reason = code === null ? `signal ${signal}` : `exit code ${code}`;
      reject(new Error(redact(cfg, `docker ${args[0]} failed (${reason}): ${tail.trim()}`)));
    });
  });
  done.catch(() => {});
  return { child, done };
}

// Chạy lệnh ngắn, trả stdout dạng chuỗi.
async function capture(cfg, args) {
  const { child, done } = launch(cfg, args, { stdout: true });
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  await done;
  return out.trim();
}

// Đẩy một luồng vào stdin của tiến trình con; lỗi giải mã được ưu tiên hơn lỗi do EOF sớm.
async function feed(source, { child, done }) {
  const piped = pipeline(source, child.stdin);
  const [pipeResult, doneResult] = await Promise.allSettled([piped, done]);
  // pg_restore --list thoát sau khi đọc xong danh mục nên stdin có thể đóng sớm (EPIPE/EOF).
  const closedEarly = ["EPIPE", "EOF"].includes(pipeResult.reason?.code);
  if (pipeResult.status === "rejected" && !closedEarly) throw pipeResult.reason;
  if (doneResult.status === "rejected") throw doneResult.reason;
}

// Lệnh PostgreSQL chạy bằng client 17 trong image ghim phiên bản, kết nối qua mạng Docker.
function pgRun(cfg, tool, args, { input = false } = {}) {
  if (!cfg.host || !cfg.user) throw new Error("PGHOST and PGUSER are required");
  const dockerArgs = ["run", "--rm", ...(input ? ["-i"] : []), "-e", "PGPASSWORD"];
  if (cfg.network) dockerArgs.push("--network", cfg.network);
  const target = ["-h", cfg.host, "-p", cfg.port, "-U", cfg.user];
  return [...dockerArgs, cfg.image, tool, ...target, ...args];
}

async function findPostgresContainer(cfg) {
  if (!PROJECT_PATTERN.test(cfg.project)) throw new Error("Invalid BACKUP_PROJECT");
  const id = await capture(cfg, [
    "ps",
    "-q",
    "--filter",
    `label=com.docker.compose.project=${cfg.project}`,
    "--filter",
    "label=com.docker.compose.service=postgres",
  ]);
  if (!/^[a-f0-9]+$/.test(id)) throw new Error("Expected one running postgres service");
  return id;
}

async function dumpCommand(cfg) {
  if (cfg.project) {
    // Chạy ngay trong container postgres của Compose: xác thực qua socket nội bộ, không cần mật khẩu.
    const id = await findPostgresContainer(cfg);
    const script = 'exec pg_dump -Fc --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"';
    return { args: ["exec", id, "sh", "-ec", script], source: `compose:${cfg.project}` };
  }
  if (!cfg.database) throw new Error("PGDATABASE is required");
  const args = pgRun(cfg, "pg_dump", ["-Fc", "--no-owner", "--no-acl", "-d", cfg.database]);
  return { args, source: `${cfg.host}:${cfg.port}/${cfg.database}` };
}

async function* encrypt(cfg, source, stats) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", cfg.key, iv);
  yield iv;
  for await (const chunk of source) {
    stats.plainBytes += chunk.length;
    yield cipher.update(chunk);
  }
  yield cipher.final();
  yield cipher.getAuthTag();
}

async function* decrypt(cfg, path) {
  const { size } = await stat(path);
  if (size <= IV_BYTES + TAG_BYTES) throw new Error("Truncated archive");
  const handle = await open(path, "r");
  const iv = Buffer.alloc(IV_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  try {
    await handle.read(iv, 0, IV_BYTES, 0);
    await handle.read(tag, 0, TAG_BYTES, size - TAG_BYTES);
  } finally {
    await handle.close();
  }
  const decipher = createDecipheriv("aes-256-gcm", cfg.key, iv);
  decipher.setAuthTag(tag);
  const body = createReadStream(path, { start: IV_BYTES, end: size - TAG_BYTES - 1 });
  for await (const chunk of body) yield decipher.update(chunk);
  try {
    yield decipher.final();
  } catch {
    throw new Error("Archive failed authentication (wrong key or corrupted file)");
  }
}

async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function syncToDisk(path) {
  const handle = await open(path, "r+");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

// Giải mã toàn bộ để xác thực GCM trước khi bất kỳ byte nào tới pg_restore (sai khóa hoặc bản hỏng).
async function verifyArchive(cfg, path) {
  await pipeline(Readable.from(decrypt(cfg, path)), async (source) => {
    for await (const chunk of source) void chunk;
  });
}

// Giải mã rồi để pg_restore --list đọc toàn bộ danh mục: bản hỏng hoặc sai khóa bị loại ở đây.
async function listArchive(cfg, path) {
  await verifyArchive(cfg, path);
  const args = ["run", "--rm", "-i", "--network", "none", cfg.image, "pg_restore", "--list"];
  const run = launch(cfg, args, { stdin: true, stdout: true });
  let listing = "";
  run.child.stdout.on("data", (chunk) => (listing += chunk));
  await feed(Readable.from(decrypt(cfg, path)), run);
  return listing.split("\n").filter((line) => line && !line.startsWith(";")).length;
}

// Chỉ chạy khi BACKUP_KEEP > 0. Mặc định tắt: không có gì bị xóa tự động.
async function pruneArchives(dir, keep, weeks, justWritten) {
  if (keep === 0) return [];
  const older = readdirSync(dir)
    .filter((name) => ARCHIVE_PATTERN.test(name) && name !== justWritten)
    .sort()
    .reverse();
  const expired = expiredArchives(older, keep, weeks);
  for (const name of expired) {
    await rm(join(dir, name));
    await rm(join(dir, `${name}.sha256`), { force: true });
  }
  return expired;
}

async function backup(cfg, dirArg) {
  const dir = resolve(dirArg);
  const name = `ud-nexus-${new Date().toISOString().replace(/[:.]/g, "")}${cfg.label && `-${cfg.label}`}.dump.enc`;
  const finalPath = join(dir, name);
  const part = `${finalPath}.partial`;
  const sumPart = `${finalPath}.sha256.partial`;
  const stale = readdirSync(dir).filter((entry) => entry.endsWith(".partial"));
  const { args, source } = await dumpCommand(cfg);
  log("backup.start", { archive: name, source, staleParts: stale });
  unfinishedFiles.add(part).add(sumPart);
  try {
    const stats = { plainBytes: 0 };
    const dump = launch(cfg, args, { stdout: true });
    const out = createWriteStream(part, { flags: "wx", mode: 0o600 });
    // pipeline vẫn thành công khi dump bị cắt giữa chừng, nên mã thoát của pg_dump phải kiểm riêng.
    await Promise.all([pipeline(encrypt(cfg, dump.child.stdout, stats), out), dump.done]);
    if (stats.plainBytes < MIN_DUMP_BYTES) throw new Error(`Dump too small (${stats.plainBytes} B)`);
    await syncToDisk(part);
    const sha256 = await sha256File(part);
    const entries = await listArchive(cfg, part);
    if (entries === 0) throw new Error("pg_restore --list returned no entries");
    await writeFile(sumPart, `${sha256}  ${name}\n`, { mode: 0o600 });
    await rename(sumPart, `${finalPath}.sha256`);
    await rename(part, finalPath);
    // Bản gắn nhãn không khớp ARCHIVE_PATTERN nên không bao giờ bị xóa, và lần chạy đó cũng không dọn.
    const pruned = cfg.label ? [] : await pruneArchives(dir, cfg.keep, cfg.weeks, name);
    const { size } = await stat(finalPath);
    log("backup.finish", {
      archive: name,
      bytes: size,
      plainBytes: stats.plainBytes,
      sha256,
      entries,
      pruned,
      weekly: cfg.weeks,
      retention: cfg.keep ? `keep ${cfg.keep}` : "off",
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    await Promise.all([rm(part, { force: true }), rm(sumPart, { force: true })]);
    throw error;
  } finally {
    unfinishedFiles.clear();
  }
}

async function checkChecksum(path) {
  let expected;
  try {
    expected = (await readFile(`${path}.sha256`, "utf8")).split(/\s+/)[0];
  } catch {
    log("checksum.missing", { archive: basename(path) });
    return;
  }
  if ((await sha256File(path)) !== expected) throw new Error("Checksum mismatch");
}

async function waitForPostgres(cfg, id) {
  for (let attempt = 1; attempt <= READY_ATTEMPTS; attempt++) {
    try {
      await capture(cfg, ["exec", id, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"]);
      return;
    } catch {
      await sleep(READY_DELAY_MS);
    }
  }
  throw new Error("Postgres not ready");
}

const COUNT_SQL = {
  tables: "SELECT count(*) FROM pg_tables WHERE schemaname='public'",
  constraints:
    "SELECT count(*) FROM pg_constraint WHERE connamespace='public'::regnamespace AND convalidated",
  unvalidated:
    "SELECT count(*) FROM pg_constraint WHERE connamespace='public'::regnamespace AND NOT convalidated",
  migrations: "SELECT count(*) FROM public._prisma_migrations WHERE finished_at IS NOT NULL",
  universities: "SELECT count(*) FROM public.universities",
  users: "SELECT count(*) FROM public.users",
};

async function drill(cfg, archive) {
  const path = resolve(archive);
  await checkChecksum(path);
  await verifyArchive(cfg, path);
  log("drill.start", { archive: basename(path) });
  const runArgs = ["run", "-d", "--rm", "--network", "none"];
  const id = await capture(cfg, [...runArgs, "-e", "POSTGRES_HOST_AUTH_METHOD=trust", cfg.image]);
  try {
    await waitForPostgres(cfg, id);
    const t0 = performance.now();
    const restoreArgs = ["exec", "-i", id, "pg_restore", "--single-transaction", "--exit-on-error"];
    const target = ["--no-owner", "--no-acl", "-U", "postgres", "-d", "postgres"];
    await feed(
      Readable.from(decrypt(cfg, path)),
      launch(cfg, [...restoreArgs, ...target], { stdin: true }),
    );
    const result = { restoreMs: Math.round(performance.now() - t0) };
    for (const [label, sql] of Object.entries(COUNT_SQL))
      result[label] = Number(
        await capture(cfg, ["exec", id, "psql", "-U", "postgres", "-At", "-c", sql]),
      );
    if (!result.tables || !result.constraints || result.unvalidated !== 0)
      throw new Error("Invalid schema after restore");
    log("drill.finish", { ...result, durationMs: Date.now() - startedAt });
  } finally {
    await capture(cfg, ["rm", "-f", id]).catch(() => {});
  }
}

async function restore(cfg, archive) {
  const path = resolve(archive);
  const db = cfg.restoreDb;
  if (!DB_NAME_PATTERN.test(db)) throw new Error("Invalid BACKUP_RESTORE_DB");
  if (db === cfg.database) throw new Error("Refusing to restore over the source database");
  await checkChecksum(path);
  await verifyArchive(cfg, path);
  const psql = (sql) =>
    capture(cfg, pgRun(cfg, "psql", ["-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql]));
  if ((await psql(`SELECT 1 FROM pg_database WHERE datname='${db}'`)) === "1")
    throw new Error(`Database ${db} already exists; drop it first`);
  log("restore.start", { archive: basename(path), target: db });
  await psql(`CREATE DATABASE "${db}"`);
  try {
    const t0 = performance.now();
    const flags = ["--single-transaction", "--exit-on-error", "--no-owner", "--no-acl", "-d", db];
    const args = pgRun(cfg, "pg_restore", flags, { input: true });
    await feed(Readable.from(decrypt(cfg, path)), launch(cfg, args, { stdin: true }));
    log("restore.finish", {
      target: db,
      restoreMs: Math.round(performance.now() - t0),
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    await psql(`DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`).catch(() => {});
    throw error;
  }
}

// Số dòng từng bảng và mọi ràng buộc của schema public, mỗi mục một dòng.
const INVENTORY_SQL = `
SELECT 'rows', relname::text, (xpath('/row/c/text()', query_to_xml(
  format('SELECT count(*) AS c FROM public.%I', relname), false, true, '')))[1]::text
FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p')
UNION ALL
SELECT 'constraint', conrelid::regclass::text || '.' || conname, contype::text || ':' || convalidated::text
FROM pg_constraint WHERE connamespace='public'::regnamespace
ORDER BY 1, 2`;

// Nguồn phải ngừng ghi từ lúc dump tới lúc so, nếu không số dòng lệch là bình thường.
async function compare(cfg, restored) {
  if (!cfg.database) throw new Error("PGDATABASE is required");
  if (!DB_NAME_PATTERN.test(restored)) throw new Error("Invalid restored database name");
  if (restored === cfg.database) throw new Error("Refusing to compare a database with itself");
  const inventory = async (db) => {
    const flags = ["-d", db, "-At", "-v", "ON_ERROR_STOP=1", "-c", INVENTORY_SQL];
    return (await capture(cfg, pgRun(cfg, "psql", flags))).split("\n");
  };
  const source = await inventory(cfg.database);
  const copy = await inventory(restored);
  const missing = source.filter((line) => !copy.includes(line));
  const extra = copy.filter((line) => !source.includes(line));
  if (missing.length || extra.length)
    throw new Error(`Databases differ; source only: [${missing}] restored only: [${extra}]`);
  const tables = source.filter((line) => line.startsWith("rows|"));
  log("compare.finish", {
    tables: tables.length,
    rows: tables.reduce((sum, line) => sum + Number(line.split("|")[2]), 0),
    constraints: source.length - tables.length,
  });
}

async function main() {
  const [action, target] = process.argv.slice(2);
  const commands = { backup, drill, restore, compare };
  if (!commands[action] || !target) throw new Error("Usage: nightly.mjs backup|drill|restore|compare TARGET");
  await commands[action](readConfig(process.env), target);
}

const onSignal = (signal) => {
  for (const file of unfinishedFiles) rmSync(file, { force: true });
  console.error(JSON.stringify({ event: "interrupted", signal }));
  process.exit(INTERRUPTED_EXIT_CODE);
};
process.on("SIGINT", onSignal);
process.on("SIGTERM", onSignal);

main().catch((error) => {
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      event: "failed",
      error: error.message,
      durationMs: Date.now() - startedAt,
    }),
  );
  process.exitCode = 1;
});
