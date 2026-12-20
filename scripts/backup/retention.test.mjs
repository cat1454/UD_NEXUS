import assert from "node:assert/strict";
import test from "node:test";
import { expiredArchives } from "./retention.mjs";

test("14 recent backups plus the newest archive of eight older weeks", () => {
  const files = Array.from({length: 90}, (_, i) => {
    const day = new Date(Date.UTC(2026, 11, 20-i)).toISOString().slice(0,10);
    return `ud-nexus-${day}T010000000Z.dump.enc`;
  });
  const expired = expiredArchives(files, 14, 8);
  assert.equal(expired.length, files.length - 13 - 8);
  assert.deepEqual(expiredArchives(files, 14, 0), files.slice(13));
  assert.deepEqual(expiredArchives(files, 0, 8), []);
  assert.equal(expired.includes(files[13]), false);
  assert.equal(expired.includes(files[14]), false);
  assert.equal(expired.includes(files[15]), true);
  assert.deepEqual(expiredArchives(["ud-nexus-2026-02-31T000000000Z.dump.enc"],1,0),[]);
});
