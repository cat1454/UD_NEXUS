// Cần Docker và image postgres:17.12-alpine. Chạy: node --test scripts/backup/nightly.test.mjs
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./nightly.mjs", import.meta.url));
const MIGRATIONS = fileURLToPath(new URL("../../packages/db/prisma/migrations/", import.meta.url));
const IMAGE = "postgres:17.12-alpine";
const PASSWORD = "pw-" + randomBytes(12).toString("hex");
const suffix = randomBytes(6).toString("hex");
const project = `bk-${suffix}`;
const network = `bk-net-${suffix}`;
const host = `pg-${suffix}`;
const dir = mkdtempSync(join(tmpdir(), "ud-backup-test-"));
const keyFile = join(dir, "key");
const passwordFile = join(dir, "pgpass");
const out = join(dir, "out");
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const psql = (sql, db = "app") =>
  docker("exec", host, "psql", "-U", "postgres", "-d", db, "-At", "-v", "ON_ERROR_STOP=1", "-c", sql);
const archives = (where = out) => readdirSync(where).filter((n) => n.endsWith(".dump.enc")).sort();

function invoke(args, extraEnv = {}) {
  const env = {
    ...process.env,
    BACKUP_KEY_FILE: keyFile,
    BACKUP_PGPASSWORD_FILE: passwordFile,
    BACKUP_DOCKER_NETWORK: network,
    PGHOST: host,
    PGUSER: "postgres",
    PGDATABASE: "app",
    ...extraEnv,
  };
  try {
    const stdout = execFileSync(process.execPath, [SCRIPT, ...args], {
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, events: stdout.trim().split("\n").map((l) => JSON.parse(l)), stdout, stderr: "" };
  } catch (error) {
    return { ok: false, stdout: String(error.stdout), stderr: String(error.stderr) };
  }
}
const finish = (result, event) => result.events.find((e) => e.event === event);

before(async () => {
  writeFileSync(keyFile, randomBytes(32), { mode: 0o600 });
  writeFileSync(passwordFile, PASSWORD + "\n", { mode: 0o600 });
  docker("network", "create", network);
  docker(
    ...["run", "-d", "--rm", "--name", host, "--network", network],
    ...["--label", `com.docker.compose.project=${project}`],
    ...["--label", "com.docker.compose.service=postgres"],
    ...["-e", `POSTGRES_PASSWORD=${PASSWORD}`, "-e", "POSTGRES_USER=postgres", "-e", "POSTGRES_DB=app"],
    IMAGE,
  );
  for (let i = 0; ; i++) {
    try {
      docker("exec", host, "pg_isready", "-h", "127.0.0.1", "-U", "postgres");
      break;
    } catch {
      if (i === 60) throw new Error("Postgres not ready");
      await sleep(500);
    }
  }
  const names = readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const sql = names
    .map((n) => readFileSync(join(MIGRATIONS, n, "migration.sql"), "utf8"))
    .join("\n");
  execFileSync("docker", ["exec", "-i", host, "psql", "-U", "postgres", "-d", "app", "-v", "ON_ERROR_STOP=1"], {
    input:
      sql +
      "\nCREATE TABLE _prisma_migrations(id text PRIMARY KEY, migration_name text NOT NULL, finished_at timestamptz);" +
      `\nINSERT INTO _prisma_migrations SELECT n, n, now() FROM unnest(ARRAY['${names.join("','")}']) n;` +
      "\nINSERT INTO universities(id,code,name) VALUES(gen_random_uuid(),'DUT','Test');" +
      "\nCREATE TABLE filler AS SELECT g AS id, md5(g::text) || repeat('x', 200) AS pad FROM generate_series(1, 100000) g;",
  });
  execFileSync(process.execPath, ["-e", `require("node:fs").mkdirSync(${JSON.stringify(out)})`]);
});

after(() => {
  for (const cmd of [["rm", "-f", host], ["network", "rm", network]]) {
    try {
      docker(...cmd);
    } catch {}
  }
  rmSync(dir, { recursive: true, force: true });
});

test("backup over the network writes an encrypted archive, checksum and structured log", () => {
  const result = invoke(["backup", out]);
  assert.ok(result.ok, result.stderr);
  const done = finish(result, "backup.finish");
  assert.deepEqual(archives(), [done.archive]);
  assert.ok(existsSync(join(out, `${done.archive}.sha256`)));
  assert.equal(readdirSync(out).filter((n) => n.endsWith(".partial")).length, 0);
  assert.ok(done.bytes > 1024 && done.entries > 10 && done.durationMs > 0);
  assert.equal(done.retention, "off");
  assert.ok(finish(result, "backup.start"));
  assert.ok(!result.stdout.includes(PASSWORD));
});

test("drill restores into a disposable instance and matches the source", () => {
  const [archive] = archives();
  const result = invoke(["drill", join(out, archive)]);
  assert.ok(result.ok, result.stderr);
  const done = finish(result, "drill.finish");
  assert.equal(done.tables, Number(psql("select count(*) from pg_tables where schemaname='public'")));
  assert.equal(
    done.constraints,
    Number(psql("select count(*) from pg_constraint where connamespace='public'::regnamespace and convalidated")),
  );
  assert.equal(done.migrations, Number(psql("select count(*) from _prisma_migrations where finished_at is not null")));
  assert.equal(done.universities, 1);
});

test("restore creates a new database and refuses an existing one or the source", () => {
  const [archive] = archives();
  const path = join(out, archive);
  const ok = invoke(["restore", path], { BACKUP_RESTORE_DB: "restored" });
  assert.ok(ok.ok, ok.stderr);
  assert.equal(psql("select count(*) from filler", "restored"), "100000");
  assert.equal(psql("select count(*) from universities", "restored"), "1");
  const equal = invoke(["compare", "restored"]);
  assert.ok(equal.ok, equal.stderr);
  assert.ok(finish(equal, "compare.finish").rows > 100000);
  psql("delete from filler where id = 1", "restored");
  assert.match(invoke(["compare", "restored"]).stderr, /Databases differ.*filler/);
  assert.equal(invoke(["restore", path], { BACKUP_RESTORE_DB: "restored" }).ok, false);
  const same = invoke(["restore", path], { BACKUP_RESTORE_DB: "app" });
  assert.match(same.stderr, /source database/);
  assert.equal(invoke(["restore", path], { BACKUP_RESTORE_DB: "Bad;name" }).ok, false);
});

test("wrong password fails without a new archive, leaks nothing and keeps the good one", () => {
  const before = archives();
  const wrong = join(dir, "wrong");
  writeFileSync(wrong, "not-the-password-" + randomBytes(6).toString("hex"), { mode: 0o600 });
  const wrongText = readFileSync(wrong, "utf8");
  const result = invoke(["backup", out], { BACKUP_PGPASSWORD_FILE: wrong });
  assert.equal(result.ok, false);
  assert.match(result.stderr, /password authentication failed/);
  assert.ok(!result.stderr.includes(wrongText) && !result.stderr.includes(PASSWORD));
  assert.deepEqual(archives(), before);
  assert.deepEqual(readdirSync(out).filter((n) => n.endsWith(".partial")), []);
});

test("pg_dump exit code is honoured even though the stream ends cleanly", () => {
  const before = archives();
  const result = invoke(["backup", out], { PGDATABASE: "missing_db" });
  assert.equal(result.ok, false);
  assert.match(result.stderr, /does not exist|exit code/);
  assert.deepEqual(archives(), before);
});

test("killing the backup mid-run leaves only a partial file and the previous archive intact", async () => {
  const before = archives();
  const env = { ...process.env, BACKUP_KEY_FILE: keyFile, BACKUP_PGPASSWORD_FILE: passwordFile };
  Object.assign(env, { BACKUP_DOCKER_NETWORK: network, PGHOST: host, PGUSER: "postgres", PGDATABASE: "app" });
  const child = spawn(process.execPath, [SCRIPT, "backup", out], { env, stdio: "ignore" });
  const exited = new Promise((r) => child.on("close", r));
  for (let i = 0; i < 400 && !readdirSync(out).some((n) => n.endsWith(".partial")); i++) await sleep(10);
  child.kill("SIGKILL");
  await exited;
  assert.deepEqual(archives(), before);
  const next = invoke(["backup", out]);
  assert.ok(next.ok, next.stderr);
  assert.equal(archives().length, before.length + 1);
  for (const n of readdirSync(out).filter((x) => x.endsWith(".partial"))) rmSync(join(out, n));
});

test("tampering, truncation and the wrong key are rejected before restore", () => {
  const [archive] = archives();
  const original = readFileSync(join(out, archive));
  const copy = join(dir, "tampered.dump.enc");
  const flipped = Buffer.from(original);
  flipped[flipped.length >> 1] ^= 1;
  writeFileSync(copy, flipped);
  assert.equal(invoke(["drill", copy]).ok, false);
  writeFileSync(copy, original.subarray(0, original.length - 100));
  assert.equal(invoke(["drill", copy]).ok, false);
  writeFileSync(copy, original);
  const other = join(dir, "other.key");
  writeFileSync(other, randomBytes(32));
  const wrongKey = invoke(["drill", copy], { BACKUP_KEY_FILE: other });
  assert.match(wrongKey.stderr, /failed authentication/);
  const sum = join(out, `${archive}.sha256`);
  writeFileSync(copy + ".sha256", readFileSync(sum, "utf8").replace(/^./, "0"));
  writeFileSync(copy, original);
  assert.match(invoke(["drill", copy]).stderr, /Checksum mismatch/);
});

test("compose mode finds the postgres container by label and retention only runs when enabled", () => {
  const mode = join(dir, "compose-out");
  execFileSync(process.execPath, ["-e", `require("node:fs").mkdirSync(${JSON.stringify(mode)})`]);
  const env = { PGHOST: "", PGUSER: "", PGDATABASE: "", BACKUP_PROJECT: project };
  for (let i = 0; i < 3; i++)
    writeFileSync(join(mode, `ud-nexus-2026-01-0${i + 1}T000000000Z.dump.enc`), "old");
  const first = invoke(["backup", mode], env);
  assert.ok(first.ok, first.stderr);
  assert.equal(archives(mode).length, 4);
  const second = invoke(["backup", mode], { ...env, BACKUP_KEEP: "2" });
  assert.ok(second.ok, second.stderr);
  assert.equal(archives(mode).length, 2);
  const labelled = invoke(["backup", mode], { ...env, BACKUP_KEEP: "1", BACKUP_LABEL: "pre-migration" });
  assert.ok(labelled.ok, labelled.stderr);
  assert.equal(archives(mode).length, 3);
  const after = invoke(["backup", mode], { ...env, BACKUP_KEEP: "1" });
  assert.ok(after.ok, after.stderr);
  const kept = archives(mode);
  assert.equal(kept.length, 2);
  assert.ok(kept.some((n) => n.endsWith("-pre-migration.dump.enc")));
  assert.equal(invoke(["backup", mode], { ...env, BACKUP_LABEL: "other" }).ok, false);
  assert.equal(invoke(["backup", mode], { ...env, BACKUP_KEY_FILE: "" }).ok, false);
  assert.equal(invoke(["backup", mode], { ...env, BACKUP_PROJECT: `missing-${project}` }).ok, false);
  assert.equal(archives(mode).length, 2);
});
