// Chạy kiểm thử tải WebSocket (T-087) theo từng mức, mỗi mức một tiến trình realtime mới từ bản build:
//   pnpm --filter @ud-nexus/realtime load:ws                     (đủ 10, 100, 250, 500, 1000)
//   pnpm --filter @ud-nexus/realtime load:ws -- --levels 10,100  (mức nhỏ để thử script)
// Từ chối chạy nếu CSDL, Redis hoặc đích không phải máy cục bộ. Hướng dẫn: docs/project/05-trien-khai.md.
import { execFile, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parseArgs } from "node:util";

import { createPrismaClient } from "@ud-nexus/db";

import { closeLoadRooms, createFixtures } from "./fixtures.mjs";
import { assertLocalTarget, hostOf } from "./protocol.js";

const run = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const REALTIME_DIR = resolve(HERE, "..");
const ROOT_ENV = resolve(REALTIME_DIR, "../../.env");
const K6_IMAGE = "grafana/k6:1.5.0";
const DEFAULT_LEVELS = "10,100,250,500,1000";
const SAMPLE_EVERY_MS = 5000;
const READY_TIMEOUT_MS = 30_000;
const STABLE_SESSION_RATE = 0.99;
const TREND_STATS = "avg,min,med,p(90),p(95),p(99),max";
const posix = (path) => path.replaceAll("\\", "/");

const { values: args } = parseArgs({
  options: {
    levels: { type: "string", default: DEFAULT_LEVELS },
    hold: { type: "string", default: "60" },
    ramp: { type: "string", default: "" },
    out: { type: "string", default: join(HERE, "out") },
    "redis-container": { type: "string", default: "ud17-redis-87" },
    "pg-container": { type: "string", default: "ud17-pg" },
    "pg-user": { type: "string", default: "udnexus" },
    "keep-running": { type: "boolean", default: false },
  },
});

function loadLocalEnvironment() {
  try {
    process.loadEnvFile(ROOT_ENV);
  } catch {
    // Biến môi trường có thể đã được đặt sẵn.
  }
  const { DATABASE_URL, REDIS_URL, REALTIME_PORT } = process.env;
  if (!DATABASE_URL || !REDIS_URL || !REALTIME_PORT) {
    throw new Error("Thiếu DATABASE_URL, REDIS_URL hoặc REALTIME_PORT (đọc từ .env của worktree).");
  }
  assertLocalTarget(DATABASE_URL, "DATABASE_URL");
  assertLocalTarget(REDIS_URL, "REDIS_URL");
  assertLocalTarget(`http://${process.env.BIND_HOST || "127.0.0.1"}`, "BIND_HOST");
  const database = new URL(DATABASE_URL).pathname.slice(1);
  if (database !== "t87") throw new Error(`Chỉ chạy trên CSDL t87, nhận "${database}".`);
  return { port: Number(REALTIME_PORT), redisHost: hostOf(REDIS_URL) };
}

function readCpuAndMemory(pid) {
  const script = `$p = Get-Process -Id ${pid} -ErrorAction Stop; "$($p.CPU) $($p.WorkingSet64)"`;
  if (process.platform === "win32") {
    return run("powershell", ["-NoProfile", "-Command", script]).then(({ stdout }) => {
      const [cpuSeconds, rss] = stdout.trim().split(" ").map(Number);
      return { cpuSeconds, rssBytes: rss };
    });
  }
  return run("sh", ["-c", `cat /proc/${pid}/stat /proc/${pid}/statm`]).then(({ stdout }) => {
    const [stat, statm] = stdout.split("\n");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    const ticksPerSecond = 100;
    return {
      cpuSeconds: (Number(fields[11]) + Number(fields[12])) / ticksPerSecond,
      rssBytes: Number(statm.split(" ")[1]) * 4096,
    };
  });
}

const dockerExec = (container, ...command) =>
  run("docker", ["exec", container, ...command]).then(({ stdout }) => stdout.trim());

async function redisInfo(container) {
  const text = await dockerExec(container, "redis-cli", "info");
  const pick = (key) => Number(new RegExp(`^${key}:(\\d+)`, "m").exec(text)?.[1] ?? NaN);
  return {
    usedMemoryMB: pick("used_memory") / 1048576,
    clients: pick("connected_clients"),
    opsPerSec: pick("instantaneous_ops_per_sec"),
  };
}

async function postgresInfo(container, user) {
  const sql =
    "select (select count(*) from pg_stat_activity where datname='t87')," +
    "(select xact_commit+xact_rollback from pg_stat_database where datname='t87')";
  const text = await dockerExec(container, "psql", "-U", user, "-d", "t87", "-At", "-c", sql);
  const [connections, transactions] = text.split("|").map(Number);
  return { connections, transactions };
}

async function containerStats(...names) {
  const { stdout } = await run("docker", [
    "stats",
    "--no-stream",
    "--format",
    "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}",
    ...names,
  ]);
  return Object.fromEntries(
    stdout
      .trim()
      .split("\n")
      .map((line) => {
        const [name, cpu, mem] = line.split("|");
        return [name, { cpuPercent: Number.parseFloat(cpu), memory: mem.split("/")[0].trim() }];
      }),
  );
}

/** Lấy mẫu định kỳ tới khi gọi `stop()`; mẫu hỏng ghi lỗi chứ không làm hỏng lần đo. */
function startSampler(pid, containers) {
  const samples = [];
  let isRunning = true;
  let previous = null;
  const loop = (async () => {
    while (isRunning) {
      const startedAt = Date.now();
      try {
        const [proc, redis, pg, stats] = await Promise.all([
          readCpuAndMemory(pid),
          redisInfo(containers.redis),
          postgresInfo(containers.pg, containers.pgUser),
          containerStats(containers.redis, containers.pg),
        ]);
        const sample = {
          at: new Date().toISOString(),
          rssMB: proc.rssBytes / 1048576,
          cpuPercent: null,
          redis: { ...redis, container: stats[containers.redis] },
          postgres: { connections: pg.connections, tps: null, container: stats[containers.pg] },
        };
        if (previous) {
          const seconds = (startedAt - previous.at) / 1000;
          sample.cpuPercent = ((proc.cpuSeconds - previous.cpu) / seconds) * 100;
          sample.postgres.tps = (pg.transactions - previous.tx) / seconds;
        }
        previous = { at: startedAt, cpu: proc.cpuSeconds, tx: pg.transactions };
        samples.push(sample);
      } catch (error) {
        samples.push({ at: new Date().toISOString(), error: String(error.message).slice(0, 200) });
      }
      await sleep(Math.max(0, SAMPLE_EVERY_MS - (Date.now() - startedAt)));
    }
  })();
  return async () => {
    isRunning = false;
    await loop;
    return samples;
  };
}

function startRealtime(port) {
  const child = spawn(process.execPath, ["dist/index.mjs"], {
    cwd: REALTIME_DIR,
    env: {
      ...process.env,
      REALTIME_PORT: String(port),
      BIND_HOST: process.env.BIND_HOST ?? "127.0.0.1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (c) => (log += c));
  return { child, log: () => log };
}

async function waitReady(port, child) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null)
      throw new Error(
        "Realtime thoát sớm: kiểm tra đã build (pnpm --filter @ud-nexus/realtime build).",
      );
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health/ready`);
      if (response.ok) return;
    } catch {
      // Chưa nghe cổng.
    }
    await sleep(300);
  }
  throw new Error("Realtime không sẵn sàng sau 30 giây.");
}

async function stopRealtime(child) {
  if (child.exitCode !== null) return;
  const exited = new Promise((done) => child.once("exit", done));
  child.kill("SIGTERM");
  await Promise.race([exited, sleep(10_000)]);
  if (child.exitCode === null) child.kill("SIGKILL");
}

function runK6({ level, hold, ramp, outDir, fixturesFile, port }) {
  const summary = `summary-${level}.json`;
  const dockerArgs = [
    ...["run", "--rm", "--name", `k6-t87-${level}`],
    ...["-v", `${posix(HERE)}:/work:ro`, "-v", `${posix(outDir)}:/out`],
    ...["-e", `TARGET_URL=http://host.docker.internal:${port}`],
    ...["-e", `VUS=${level}`, "-e", `HOLD_S=${hold}`, "-e", `RAMP_S=${ramp}`],
    ...["-e", `FIXTURES=/out/${fixturesFile}`],
    K6_IMAGE,
    ...["run", `--summary-trend-stats=${TREND_STATS}`, `--summary-export=/out/${summary}`],
    "/work/ws-load.js",
  ];
  return new Promise((done) => {
    const child = spawn("docker", dockerArgs, { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (c) => (output += c));
    child.on("close", (code) => done({ code, output, summary: join(outDir, summary) }));
  });
}

const percent = (value) => (value === undefined ? "n/a" : `${(value * 100).toFixed(2)}%`);
const peak = (samples, pick) => Math.max(...samples.map(pick).filter(Number.isFinite), 0);

function digest(level, k6, samples, extra) {
  const metrics = JSON.parse(readFileSync(k6.summary, "utf8")).metrics;
  const trend = (name) => metrics[name] ?? null;
  const count = (name) => metrics[name]?.count ?? 0;
  const rate = (name) => metrics[name]?.value;
  const good = samples.filter((s) => !s.error);
  return {
    level,
    k6ExitCode: k6.code,
    thresholdsCrossed: k6.code === 99,
    wsOpened: count("ud_ws_opened"),
    sessionOkRate: rate("ud_session_ok"),
    roomJoinOkRate: rate("ud_join_ok"),
    sendOkRate: rate("ud_send_ok"),
    connectErrors: count("ud_connect_error"),
    unexpectedCloses: count("ud_unexpected_close"),
    wsErrors: count("ud_ws_error"),
    ackTimeouts: count("ud_ack_timeouts"),
    pingsAnswered: count("ud_pings_answered"),
    eventsReceived: count("ud_events_received"),
    latencyMs: Object.fromEntries(
      [
        "ud_engine_open_ms",
        "ud_session_ready_ms",
        "ud_room_joined_ms",
        "ud_send_ack_ms",
        "ud_message_echo_ms",
        "ud_message_peer_ms",
        "ud_sync_ack_ms",
      ].map((name) => [name, trend(name)]),
    ),
    resources: {
      realtimePeakCpuPercent: peak(good, (s) => s.cpuPercent),
      realtimePeakRssMB: peak(good, (s) => s.rssMB),
      redisPeakMemoryMB: peak(good, (s) => s.redis.usedMemoryMB),
      redisPeakClients: peak(good, (s) => s.redis.clients),
      redisPeakOpsPerSec: peak(good, (s) => s.redis.opsPerSec),
      redisContainerPeakCpuPercent: peak(good, (s) => s.redis.container?.cpuPercent),
      postgresPeakConnections: peak(good, (s) => s.postgres.connections),
      postgresPeakTps: peak(good, (s) => s.postgres.tps),
      postgresContainerPeakCpuPercent: peak(good, (s) => s.postgres.container?.cpuPercent),
      sampleErrors: samples.length - good.length,
    },
    ...extra,
  };
}

function isStable(result) {
  return (
    !result.thresholdsCrossed &&
    (result.sessionOkRate ?? 0) >= STABLE_SESSION_RATE &&
    result.unexpectedCloses === 0 &&
    result.k6ExitCode === 0
  );
}

function markdownRow(r) {
  const l = r.latencyMs;
  const p = (name, stat) => (l[name]?.[stat] === undefined ? "n/a" : l[name][stat].toFixed(0));
  return `| ${r.level} | ${r.wsOpened} | ${percent(r.sessionOkRate)} | ${percent(r.roomJoinOkRate)} | ${p("ud_session_ready_ms", "p(95)")} | ${p("ud_message_peer_ms", "med")} / ${p("ud_message_peer_ms", "p(95)")} / ${p("ud_message_peer_ms", "p(99)")} | ${r.connectErrors + r.wsErrors} | ${r.unexpectedCloses} | ${r.resources.realtimePeakCpuPercent.toFixed(0)}% / ${r.resources.realtimePeakRssMB.toFixed(0)} MB | ${r.resources.redisPeakMemoryMB.toFixed(1)} MB / ${r.resources.redisPeakClients} | ${r.resources.postgresPeakConnections} / ${r.resources.postgresPeakTps.toFixed(0)} | ${isStable(r) ? "ổn định" : "MẤT ỔN ĐỊNH"} |`;
}

async function main() {
  const { port } = loadLocalEnvironment();
  assertLocalTarget(`http://localhost:${port}`);
  const levels = args.levels.split(",").map(Number);
  const hold = Number(args.hold);
  const outDir = resolve(args.out);
  mkdirSync(outDir, { recursive: true });
  const containers = {
    redis: args["redis-container"],
    pg: args["pg-container"],
    pgUser: args["pg-user"],
  };
  const prisma = createPrismaClient(process.env.DATABASE_URL);
  const results = [];
  try {
    for (const level of levels) {
      const ramp = args.ramp === "" ? Math.max(5, Math.ceil(level / 50)) : Number(args.ramp);
      console.info(`\n=== Mức ${level} kết nối (ramp ${ramp}s, giữ ${hold}s) ===`);
      const closed = await closeLoadRooms(prisma);
      if (closed > 0) console.info(`Đã kết thúc ${closed} phòng thử tải còn mở từ lượt trước.`);
      const fixtures = await createFixtures(prisma, level);
      const fixturesFile = `fixtures-${level}.json`;
      writeFileSync(join(outDir, fixturesFile), JSON.stringify(fixtures), { mode: 0o600 });
      const realtime = startRealtime(port);
      let stopSampler;
      try {
        await waitReady(port, realtime.child);
        stopSampler = startSampler(realtime.child.pid, containers);
        const k6 = await runK6({ level, hold, ramp, outDir, fixturesFile, port });
        const samples = await stopSampler();
        stopSampler = undefined;
        writeFileSync(join(outDir, `k6-${level}.log`), k6.output);
        writeFileSync(join(outDir, `samples-${level}.json`), JSON.stringify(samples, null, 1));
        const result = digest(level, k6, samples, {
          ramp,
          hold,
          realtimeLogTail: realtime.log().slice(-1500),
        });
        results.push(result);
        writeFileSync(join(outDir, `result-${level}.json`), JSON.stringify(result, null, 2));
        console.info(markdownRow(result));
        if (!isStable(result)) {
          console.info(`Dừng ở mức ${level}: mất ổn định, không chạy các mức cao hơn.`);
          break;
        }
      } finally {
        await stopSampler?.();
        await stopRealtime(realtime.child);
      }
    }
  } finally {
    await prisma.$disconnect();
  }
  const header =
    "| Mức | WS mở | Phiên hoạt động | Vào phòng | Sẵn sàng p95 (ms) | Phát tin tới người kia p50/p95/p99 (ms) | Lỗi | Rớt | CPU / RSS realtime | Redis | PG kết nối / tps | Kết luận |\n|---|---|---|---|---|---|---|---|---|---|---|---|";
  const table = `${header}\n${results.map(markdownRow).join("\n")}\n`;
  writeFileSync(join(outDir, "report.md"), table);
  console.info(`\n${table}\nKết quả chi tiết: ${outDir}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
