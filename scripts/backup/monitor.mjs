#!/usr/bin/env node
// Giám sát sao lưu (T-113), không cần khóa mã hóa.
//   node monitor.mjs check THƯ_MỤC   thoát 1 nếu bản mới nhất cũ quá RPO (24 giờ) hoặc chưa có bản nào
//   node monitor.mjs alert TÊN_UNIT  gửi cảnh báo tới webhook BACKUP_ALERT_URL
import { readdirSync } from "node:fs";
import { hostname } from "node:os";

const RPO_HOURS = 24;
const MS_PER_HOUR = 3_600_000;
const ALERT_TIMEOUT_MS = 15_000;
// Tính cả bản gắn nhãn (pre-migration, pre-acceptance); không tính .partial và .sha256.
const NAME_PATTERN =
  /^ud-nexus-(\d{4}-\d\d-\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})Z(?:-pre-[a-z]+)?\.dump\.enc$/;

const log = (event, fields = {}) =>
  console.info(JSON.stringify({ ts: new Date().toISOString(), event, ...fields }));

function check(dir) {
  const stamps = readdirSync(dir).flatMap((name) => {
    const match = NAME_PATTERN.exec(name);
    if (!match) return [];
    const [, date, hour, minute, second, ms] = match;
    const time = Date.parse(`${date}T${hour}:${minute}:${second}.${ms}Z`);
    return Number.isFinite(time) ? [{ name, time }] : [];
  });
  if (stamps.length === 0) throw new Error("No backup archive found");
  const latest = stamps.reduce((a, b) => (b.time > a.time ? b : a));
  const ageHours = Number(((Date.now() - latest.time) / MS_PER_HOUR).toFixed(2));
  if (ageHours > RPO_HOURS)
    throw new Error(`Latest backup ${latest.name} is ${ageHours}h old (RPO ${RPO_HOURS}h)`);
  log("check.ok", { archive: latest.name, ageHours });
}

async function alert(unit) {
  const url = process.env.BACKUP_ALERT_URL;
  if (!url) throw new Error(`BACKUP_ALERT_URL is required; ${unit} failed and nobody was told`);
  const message = `UD Nexus backup: ${unit} failed on ${hostname()}. Check journalctl -u ${unit}`;
  // "text" cho Slack/Google Chat, "content" cho Discord.
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: message, content: message }),
    signal: AbortSignal.timeout(ALERT_TIMEOUT_MS),
  }).catch(() => {
    // Lỗi gốc của fetch có thể chứa URL (bí mật của webhook).
    throw new Error("Alert webhook unreachable");
  });
  if (!response.ok) throw new Error(`Alert webhook returned ${response.status}`);
  log("alert.sent", { unit });
}

const [action, target] = process.argv.slice(2);
try {
  const commands = { check, alert };
  if (!commands[action] || !target) throw new Error("Usage: monitor.mjs check|alert TARGET");
  await commands[action](target);
} catch (error) {
  log("failed", { error: error.message });
  process.exitCode = 1;
}
