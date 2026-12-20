import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const SCRIPT = fileURLToPath(new URL("./monitor.mjs", import.meta.url));
const run = (args, env = {}) =>
  promisify(execFile)(process.execPath, [SCRIPT, ...args], {
    env: { ...process.env, BACKUP_ALERT_URL: "", ...env },
  }).then(
    ({ stdout }) => ({ ok: true, stdout }),
    (error) => ({ ok: false, stdout: error.stdout }),
  );
const archiveName = (hoursAgo, label = "") => {
  const stamp = new Date(Date.now() - hoursAgo * 3_600_000).toISOString().replace(/[:.]/g, "");
  return `ud-nexus-${stamp}${label}.dump.enc`;
};

test("check fails without a backup inside the 24 hour RPO", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ud-monitor-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal((await run(["check", dir])).ok, false);
  writeFileSync(join(dir, archiveName(25)), "x");
  writeFileSync(join(dir, `${archiveName(0)}.partial`), "x");
  assert.match((await run(["check", dir])).stdout, /RPO 24h/);
  writeFileSync(join(dir, archiveName(1, "-pre-migration")), "x");
  assert.equal((await run(["check", dir])).ok, true);
});

test("alert posts to the webhook and fails loudly when it cannot", async (t) => {
  const bodies = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      bodies.push(JSON.parse(body));
      response.writeHead(request.url === "/ok" ? 204 : 500).end();
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const sent = await run(["alert", "a.service"], { BACKUP_ALERT_URL: `${base}/ok` });
  assert.equal(sent.ok, true);
  assert.match(bodies[0].text, /a\.service failed/);
  assert.equal((await run(["alert", "a.service"], { BACKUP_ALERT_URL: `${base}/no` })).ok, false);
  assert.match((await run(["alert", "a.service"])).stdout, /BACKUP_ALERT_URL is required/);
});
