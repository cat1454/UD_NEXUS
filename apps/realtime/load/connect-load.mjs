// Đo tốc độ nhận kết nối: mở `count` phiên Socket.IO vào /drop với `rate` kết nối mỗi giây (0 = mở cùng
// lúc, giống mọi người nối lại sau khi máy chủ khởi động lại), giữ `hold` giây rồi báo kết quả JSON.
// Dùng socket thô và nhiều tiến trình để bộ phát không thành nút thắt trước máy chủ.
//   node connect-load.mjs --url http://127.0.0.1:4001 --fixtures out/fixtures.json --count 3000 --rate 3000
import cluster from "node:cluster";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { connect } from "node:net";
import { parseArgs } from "node:util";

import {
  LOCAL_HOSTS,
  assertLocalTarget,
  encodeConnect,
  encodeEvent,
  parseSocketPacket,
} from "./protocol.js";

const NSP = "/drop";
const TICK_MS = 5;
const HTTP_PORT = 80;
const HEADER_END = Buffer.from("\r\n\r\n");
const OPCODE = { text: 1, close: 8, ping: 9 };

const { values: args } = parseArgs({
  options: {
    url: { type: "string", default: "http://127.0.0.1:4001" },
    // Tên container của máy chủ khi bộ phát chạy trong cùng mạng Docker nội bộ.
    "allow-host": { type: "string", default: "" },
    fixtures: { type: "string" },
    count: { type: "string", default: "1000" },
    rate: { type: "string", default: "0" },
    hold: { type: "string", default: "10" },
    timeout: { type: "string", default: "20" },
    procs: { type: "string", default: "4" },
    // Vào phòng ngay sau khi kết nối, như người dùng thật; "ready" khi đó tính tới lúc nhận chi tiết phòng.
    join: { type: "boolean", default: false },
    origin: { type: "string", default: "http://localhost:3000" },
  },
});

const target = new URL(args.url);
if (args["allow-host"] !== target.hostname) assertLocalTarget(args.url, "url");
if (args["allow-host"].includes(".")) {
  throw new Error(`--allow-host chỉ nhận tên container, ngoài ${LOCAL_HOSTS.join(", ")}.`);
}
const count = Number(args.count);
const procs = Number(args.procs);

/** Khung văn bản từ client phải có mặt nạ; mặt nạ toàn 0 giữ nguyên nội dung. Chỉ dùng cho tin ngắn. */
function textFrame(text) {
  const payload = Buffer.from(text);
  return Buffer.concat([Buffer.from([0x81, 0x80 | payload.length, 0, 0, 0, 0]), payload]);
}

/** Đọc một khung từ máy chủ; `null` khi chưa đủ dữ liệu. */
function readFrame(buffer) {
  if (buffer.length < 2) return null;
  const short = buffer[1] & 0x7f;
  const headerLength = short === 126 ? 4 : short === 127 ? 10 : 2;
  if (buffer.length < headerLength) return null;
  const length =
    short === 126
      ? buffer.readUInt16BE(2)
      : short === 127
        ? Number(buffer.readBigUInt64BE(2))
        : short;
  const end = headerLength + length;
  if (buffer.length < end) return null;
  return { opcode: buffer[0] & 0x0f, text: buffer.toString("utf8", headerLength, end), end };
}

function openSession({ token, roomId }, report) {
  const startedAt = Date.now();
  let isSettled = false;
  let isUpgraded = false;
  let buffered = Buffer.alloc(0);
  const socket = connect({
    host: target.hostname,
    port: Number(target.port || HTTP_PORT),
    noDelay: true,
  });
  const settle = (outcome) => {
    if (isSettled) return;
    isSettled = true;
    clearTimeout(timer);
    report({ outcome, startedAt, endedAt: Date.now() });
    if (outcome !== "ready") socket.destroy();
  };
  const timer = setTimeout(() => settle("timeout"), Number(args.timeout) * 1000);

  const onText = (text) => {
    if (text[0] === "0") socket.write(textFrame(encodeConnect(NSP)));
    else if (text[0] === "2") socket.write(textFrame("3"));
    else if (text[0] === "4") {
      const { type, payload } = parseSocketPacket(text.slice(1));
      if (type === "CONNECT" && args.join) {
        socket.write(textFrame(encodeEvent(NSP, 1, "join_room", { roomId })));
      } else if (type === "CONNECT") settle("ready");
      else if (type === "ACK") settle(payload[0].roomId === roomId ? "ready" : "join_failed");
      else if (type === "CONNECT_ERROR") settle("rejected");
    }
  };

  socket.on("connect", () => {
    socket.write(
      [
        "GET /socket.io/?EIO=4&transport=websocket HTTP/1.1",
        `Host: ${target.host}`,
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Key: ${randomBytes(16).toString("base64")}`,
        "Sec-WebSocket-Version: 13",
        `Origin: ${args.origin}`,
        `Cookie: ud_session=${token}`,
        "\r\n",
      ].join("\r\n"),
    );
  });
  socket.on("data", (chunk) => {
    buffered = buffered.length === 0 ? chunk : Buffer.concat([buffered, chunk]);
    if (!isUpgraded) {
      const headerEnd = buffered.indexOf(HEADER_END);
      if (headerEnd < 0) return;
      const status = buffered.toString("latin1", 9, 12);
      if (status !== "101") return settle(`http_${status}`);
      isUpgraded = true;
      buffered = buffered.subarray(headerEnd + HEADER_END.length);
    }
    for (let frame = readFrame(buffered); frame !== null; frame = readFrame(buffered)) {
      buffered = buffered.subarray(frame.end);
      if (frame.opcode === OPCODE.close) return socket.destroy();
      if (frame.opcode === OPCODE.text) onText(frame.text);
    }
  });
  socket.on("error", (error) => settle(error.code ?? "error"));
  socket.on("close", () => {
    settle("closed");
    socket.isGone = true;
  });
  return socket;
}

async function runWorker() {
  const worker = cluster.worker.id - 1;
  const mine = JSON.parse(readFileSync(args.fixtures, "utf8"))
    .slice(0, count)
    .filter((_, index) => index % procs === worker);
  const rate = Number(args.rate) / procs;
  const results = [];
  const sockets = [];
  process.send("loaded");
  await new Promise((start) => process.once("message", start));

  const beganAt = performance.now();
  await new Promise((done) => {
    const report = (result) => {
      results.push(result);
      if (results.length === mine.length) done();
    };
    const openDue = () => {
      const due = rate === 0 ? mine.length : ((performance.now() - beganAt) / 1000) * rate + 1;
      while (sockets.length < Math.min(due, mine.length)) {
        sockets.push(openSession(mine[sockets.length], report));
      }
      if (sockets.length < mine.length) setTimeout(openDue, TICK_MS);
    };
    openDue();
  });
  process.send({ results });
  await new Promise((finish) => process.once("message", finish));
  const alive = sockets.filter((socket) => socket.isGone !== true && !socket.destroyed).length;
  process.send({ alive }, () => process.exit(0));
}

const percentile = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? null;

async function runPrimary() {
  if (!args.fixtures) throw new Error("Thiếu --fixtures (tệp do connect-run.mjs tạo).");
  const workers = Array.from({ length: procs }, () => cluster.fork());
  const replies = () =>
    Promise.all(workers.map((worker) => new Promise((done) => worker.once("message", done))));
  const broadcast = (message) => workers.forEach((worker) => worker.send(message));

  await replies();
  const opened = replies();
  broadcast("start");
  const results = (await opened).flatMap((reply) => reply.results);
  await new Promise((done) => setTimeout(done, Number(args.hold) * 1000));
  const closing = replies();
  broadcast("finish");
  const alive = (await closing).reduce((sum, reply) => sum + reply.alive, 0);

  const ready = results.filter((result) => result.outcome === "ready");
  const waits = ready.map((r) => r.endedAt - r.startedAt).sort((a, b) => a - b);
  const firstStart = Math.min(...results.map((r) => r.startedAt));
  const seconds = (Math.max(...ready.map((r) => r.endedAt), firstStart + 1) - firstStart) / 1000;
  const outcomes = Object.groupBy(results, (result) => result.outcome);
  console.info(
    JSON.stringify({
      count,
      requestedRate: Number(args.rate) || "cùng lúc",
      outcomes: Object.fromEntries(Object.entries(outcomes).map(([k, v]) => [k, v.length])),
      seconds: Number(seconds.toFixed(2)),
      readyPerSecond: Math.round(ready.length / seconds),
      readyMs: {
        p50: percentile(waits, 50),
        p95: percentile(waits, 95),
        p99: percentile(waits, 99),
      },
      aliveAfterHold: alive,
    }),
  );
}

await (cluster.isPrimary ? runPrimary() : runWorker());
