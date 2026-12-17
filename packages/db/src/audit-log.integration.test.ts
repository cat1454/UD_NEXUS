import { readFileSync } from "node:fs";

import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import {
  appendAuditLog,
  appendOrganizerMemberAudit,
  canonicalAuditJson,
  hashAuditRow,
  verifyAuditLogIntegrity,
} from "./audit-log";
import { Prisma } from "./generated/prisma/client";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "./testing/factories";

let db: IsolatedTestDatabase;
const genesis = "0".repeat(64);
const at = new Date("2026-12-16T10:11:12.345Z");
const grants = readFileSync(
  new URL("../scripts/audit-runtime-grants.sql", import.meta.url),
  "utf8",
);

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t028");
});
beforeEach(async () => {
  await db.reset();
});
afterAll(async () => {
  await db?.drop();
});

async function append(action = "TEST", createdAt = at) {
  return db.prisma.$transaction((tx) => appendAuditLog(tx, { action, createdAt }));
}

it("verifies empty/genesis and a valid chain, including multiple appends in one transaction", async () => {
  expect(await verifyAuditLogIntegrity(db.prisma)).toEqual({
    valid: true,
    checkedCount: 0,
    firstBrokenId: null,
  });
  const first = await append();
  expect(first.prevHash).toBe(genesis);
  await db.prisma.$transaction(async (tx) => {
    const second = await appendAuditLog(tx, { action: "SECOND" });
    const third = await appendAuditLog(tx, { action: "THIRD" });
    expect(second.prevHash).toBe(first.rowHash);
    expect(third.prevHash).toBe(second.rowHash);
  });
  expect(await verifyAuditLogIntegrity(db.prisma)).toEqual({
    valid: true,
    checkedCount: 3,
    firstBrokenId: null,
  });
});

it("round-trips uppercase UUIDs, nested JSON, nulls, offsets and IPv4/IPv6 through PostgreSQL", async () => {
  const user = await createTestFactories(db.prisma).user();
  for (const ipAddress of [
    null,
    "127.0.0.1",
    "2001:0DB8:0000:0000:0000:0000:0000:0001",
    "192.0.2.4/24",
  ]) {
    const row = await db.prisma.$transaction((tx) =>
      appendAuditLog(tx, {
        actorId: user.id.toUpperCase(),
        actorRole: "ADMIN",
        action: "CANONICAL",
        targetType: "USER",
        targetId: user.id.toUpperCase(),
        correlationId: user.id.toUpperCase(),
        reason: "Lý do kiểm thử",
        beforeData: { z: [null, true, { b: 1e-7, a: "Tiếng Việt" }], a: -0 },
        afterData: { z: null, ignored: undefined, a: { second: 2, first: 1 } },
        ipAddress,
        createdAt: new Date("2026-12-16T17:11:12.345+07:00"),
      }),
    );
    expect(row.actorId).toBe(user.id);
    expect(row.createdAt).toEqual(at);
  }
  await append();
  expect(await verifyAuditLogIntegrity(db.prisma)).toEqual({
    valid: true,
    checkedCount: 5,
    firstBrokenId: null,
  });
});

it("keeps the organizer wrapper from PR #285 on the shared chain", async () => {
  const user = await createTestFactories(db.prisma).user();
  await db.prisma.$transaction((tx) =>
    appendOrganizerMemberAudit(tx, {
      actorId: user.id.toUpperCase(),
      actorRole: "LEAD",
      action: "ORGANIZER_MEMBER_REVOKED",
      targetId: user.id.toUpperCase(),
      correlationId: "invalid-correlation",
      beforeData: { active: true },
      afterData: { active: false },
      createdAt: at,
    }),
  );
  await append();
  expect((await verifyAuditLogIntegrity(db.prisma)).valid).toBe(true);
  expect(await db.prisma.auditLog.findFirst()).toMatchObject({
    correlationId: null,
    targetType: "ORGANIZER_MEMBER",
  });
});

it.each([
  "UPDATE audit_logs SET action = 'CHANGED'",
  "DELETE FROM audit_logs",
  "TRUNCATE audit_logs",
  "TRUNCATE users CASCADE",
])("owner cannot mutate rows through ordinary SQL: %s", async (sql) => {
  await append();
  await expect(db.prisma.$executeRawUnsafe(sql)).rejects.toThrow("audit_logs is append-only");
  expect(await db.prisma.auditLog.count()).toBe(1);
  expect((await verifyAuditLogIntegrity(db.prisma)).valid).toBe(true);
});

it("isolated fixture reset restores the TRUNCATE guard", async () => {
  await append();
  await db.reset();
  expect(await db.prisma.auditLog.count()).toBe(0);
  await expect(db.prisma.$executeRaw`TRUNCATE audit_logs`).rejects.toThrow("append-only");
});

it.each([
  "UPDATE audit_logs SET action = 'TAMPERED' WHERE id = (SELECT min(id) FROM audit_logs)",
  "UPDATE audit_logs SET prev_hash = repeat('f', 64) WHERE id = (SELECT min(id) FROM audit_logs)",
  "UPDATE audit_logs SET row_hash = repeat('f', 64) WHERE id = (SELECT min(id) FROM audit_logs)",
  "UPDATE audit_logs SET created_at = created_at + interval '1 microsecond' WHERE id = (SELECT min(id) FROM audit_logs)",
])("detects controlled corruption and restores trigger: %s", async (sql) => {
  const first = await append();
  await append("SECOND");
  await db.prisma.$transaction(async (tx) => {
    await tx.$executeRaw`ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_no_update_delete`;
    await tx.$executeRawUnsafe(sql);
    await tx.$executeRaw`ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_no_update_delete`;
  });
  expect(await verifyAuditLogIntegrity(db.prisma)).toEqual({
    valid: false,
    checkedCount: 1,
    firstBrokenId: first.id.toString(),
  });
  await expect(db.prisma.$executeRaw`DELETE FROM audit_logs`).rejects.toThrow("append-only");
});

it("checks range boundaries against the actual predecessor, even with non-monotonic timestamps", async () => {
  const first = await append("FIRST", new Date("2026-12-15"));
  await append("OUTSIDE", new Date("2026-12-18"));
  const selected = await append("SELECTED", at);
  expect(await verifyAuditLogIntegrity(db.prisma, { from: at, to: at })).toEqual({
    valid: true,
    checkedCount: 1,
    firstBrokenId: null,
  });
  expect(
    (await verifyAuditLogIntegrity(db.prisma, { from: new Date("2027-01-01") })).checkedCount,
  ).toBe(0);
  await db.prisma.$transaction(async (tx) => {
    await tx.$executeRaw`ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_no_update_delete`;
    await tx.auditLog.update({ where: { id: selected.id }, data: { prevHash: first.rowHash } });
    await tx.$executeRaw`ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_no_update_delete`;
  });
  expect(await verifyAuditLogIntegrity(db.prisma, { from: at, to: at })).toEqual({
    valid: false,
    checkedCount: 1,
    firstBrokenId: selected.id.toString(),
  });
});

it("rejects a broken link even when the row's own hash was recomputed correctly", async () => {
  await append();
  const row = await append("SECOND");
  const { prevHash: originalPrevHash, rowHash: originalRowHash, ...content } = row;
  expect(originalPrevHash).not.toBe(genesis);
  const rowHash = hashAuditRow(genesis, canonicalAuditJson(content));
  expect(rowHash).not.toBe(originalRowHash);
  await db.prisma.$transaction(async (tx) => {
    await tx.$executeRaw`ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_no_update_delete`;
    await tx.auditLog.update({ where: { id: row.id }, data: { prevHash: genesis, rowHash } });
    await tx.$executeRaw`ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_no_update_delete`;
  });
  expect(await verifyAuditLogIntegrity(db.prisma)).toEqual({
    valid: false,
    checkedCount: 2,
    firstBrokenId: row.id.toString(),
  });
});

it("finds a deleted interior row at its next link (controlled owner fixture)", async () => {
  await append();
  const removed = await append("REMOVED");
  const next = await append("NEXT");
  await db.prisma.$transaction(async (tx) => {
    await tx.$executeRaw`ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_no_update_delete`;
    await tx.auditLog.delete({ where: { id: removed.id } });
    await tx.$executeRaw`ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_no_update_delete`;
  });
  expect(await verifyAuditLogIntegrity(db.prisma)).toEqual({
    valid: false,
    checkedCount: 2,
    firstBrokenId: next.id.toString(),
  });
});

it("serializes 24 concurrent PostgreSQL transactions without forks", async () => {
  const rows = await Promise.all(
    Array.from({ length: 24 }, (_, i) =>
      db.prisma.$transaction(
        async (tx) => {
          const row = await appendAuditLog(tx, { action: `WRITER_${i}`, createdAt: at });
          await tx.$queryRaw`SELECT 1 FROM pg_sleep(0.01)`;
          return row;
        },
        { maxWait: 30_000, timeout: 30_000 },
      ),
    ),
  );
  expect(new Set(rows.map((row) => row.rowHash)).size).toBe(24);
  const ordered = await db.prisma.auditLog.findMany({ orderBy: { id: "asc" } });
  expect(ordered[0]!.prevHash).toBe(genesis);
  for (let i = 1; i < ordered.length; i++)
    expect(ordered[i]!.prevHash).toBe(ordered[i - 1]!.rowHash);
  expect(await verifyAuditLogIntegrity(db.prisma)).toEqual({
    valid: true,
    checkedCount: 24,
    firstBrokenId: null,
  });
});

it("rolls back business changes on audit error, and audit on business error; sequence gaps are valid", async () => {
  const user = await createTestFactories(db.prisma).user();
  await expect(
    db.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { fullName: "Changed" } });
      await appendAuditLog(tx, { action: "IDENTITY_VIEWED", reason: null });
    }),
  ).rejects.toThrow("ck_audit_identity_reason");
  expect((await db.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).fullName).toBe(
    user.fullName,
  );
  await expect(
    db.prisma.$transaction(async (tx) => {
      await appendAuditLog(tx, { action: "ROLLBACK" });
      await tx.user.update({
        where: { id: "00000000-0000-0000-0000-000000000000" },
        data: { fullName: "Missing" },
      });
    }),
  ).rejects.toThrow();
  expect(await db.prisma.auditLog.count()).toBe(0);
  const row = await append();
  expect(row.id).toBeGreaterThan(2n);
  expect((await verifyAuditLogIntegrity(db.prisma)).valid).toBe(true);
});

it.each([
  Prisma.TransactionIsolationLevel.RepeatableRead,
  Prisma.TransactionIsolationLevel.Serializable,
])("rejects stale snapshot isolation: %s", async (isolationLevel) => {
  await expect(
    db.prisma.$transaction((tx) => appendAuditLog(tx, { action: "UNSAFE" }), { isolationLevel }),
  ).rejects.toThrow("READ COMMITTED");
  expect(await db.prisma.auditLog.count()).toBe(0);
});

it("runtime role can SELECT/INSERT but cannot mutate, truncate, disable triggers or reset sequence", async () => {
  const role = `${db.schemaName}_runtime`;
  const rollback = new Error("rollback test role");
  await expect(
    db.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE ROLE "${role}" NOLOGIN`);
      await tx.$queryRaw`SELECT set_config('ud_nexus.audit_runtime_role', ${role}, true)`;
      await tx.$executeRawUnsafe(grants);
      await tx.$executeRawUnsafe(`SET LOCAL ROLE "${role}"`);
      await appendAuditLog(tx, { action: "RUNTIME_INSERT" });
      expect((await verifyAuditLogIntegrity(tx)).valid).toBe(true);
      const privileges = await tx.$queryRaw<{ allowed: boolean; forbidden: boolean }[]>`
      SELECT has_table_privilege(current_user, 'audit_logs', 'SELECT,INSERT') AS allowed,
        has_table_privilege(current_user, 'audit_logs', 'UPDATE,DELETE,TRUNCATE,TRIGGER') AS forbidden
    `;
      expect(privileges).toEqual([{ allowed: true, forbidden: false }]);
      for (const sql of [
        "UPDATE audit_logs SET action = 'X'",
        "DELETE FROM audit_logs",
        "TRUNCATE audit_logs",
        "ALTER TABLE audit_logs DISABLE TRIGGER ALL",
        "SELECT setval('audit_logs_id_seq', 1)",
      ]) {
        await tx.$executeRaw`SAVEPOINT denied_operation`;
        await expect(tx.$executeRawUnsafe(sql)).rejects.toThrow(/permission denied|must be owner/);
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT denied_operation`;
      }
      await tx.$executeRaw`RESET ROLE`;
      throw rollback;
    }),
  ).rejects.toBe(rollback);
});

it("rejects a root Prisma client whose transaction lock would be released immediately", async () => {
  await expect(appendAuditLog(db.prisma, { action: "AUTOCOMMIT" })).rejects.toThrow(
    "interactive transaction",
  );
  expect(await db.prisma.auditLog.count()).toBe(0);
});

it.each(["INHERIT", "NOINHERIT"])(
  "grant script refuses forbidden group privileges with %s",
  async (inherit) => {
    const role = `${db.schemaName}_runtime`;
    const group = `${db.schemaName}_group`;
    await expect(
      db.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`CREATE ROLE "${group}" NOLOGIN`);
        await tx.$executeRawUnsafe(`CREATE ROLE "${role}" NOLOGIN ${inherit}`);
        await tx.$executeRawUnsafe(`GRANT "${group}" TO "${role}"`);
        await tx.$executeRawUnsafe(`GRANT TRUNCATE ON audit_logs TO "${group}"`);
        await tx.$queryRaw`SELECT set_config('ud_nexus.audit_runtime_role', ${role}, true)`;
        await tx.$executeRawUnsafe(grants);
      }),
    ).rejects.toThrow("Audit runtime role retains forbidden privileges");
  },
);

it("grant script refuses the owner role", async () => {
  await expect(
    db.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('ud_nexus.audit_runtime_role', current_user, true)`;
      await tx.$executeRawUnsafe(grants);
    }),
  ).rejects.toThrow("Audit runtime role must not");
});

it("rejects invalid/inverted integrity ranges", async () => {
  await expect(verifyAuditLogIntegrity(db.prisma, { from: new Date("bad") })).rejects.toThrow(
    "Invalid audit range",
  );
  await expect(
    verifyAuditLogIntegrity(db.prisma, { from: at, to: new Date("2020-01-01") }),
  ).rejects.toThrow("Invalid audit range");
  await expect(verifyAuditLogIntegrity(db.prisma, {}, { batchSize: 0 })).rejects.toThrow(
    "batch size",
  );
});

it("verifies across keyset batches and reports the first broken row of a later batch", async () => {
  const rows = [];
  for (let i = 0; i < 5; i++) rows.push(await append(`BATCH_${i}`));
  for (const batchSize of [1, 2, 5, 6]) {
    expect(await verifyAuditLogIntegrity(db.prisma, {}, { batchSize })).toEqual({
      valid: true,
      checkedCount: 5,
      firstBrokenId: null,
    });
  }
  const broken = rows[3]!;
  await db.prisma.$transaction(async (tx) => {
    await tx.$executeRaw`ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_no_update_delete`;
    await tx.auditLog.update({ where: { id: broken.id }, data: { action: "TAMPERED" } });
    await tx.$executeRaw`ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_no_update_delete`;
  });
  expect(await verifyAuditLogIntegrity(db.prisma, {}, { batchSize: 2 })).toEqual({
    valid: false,
    checkedCount: 4,
    firstBrokenId: broken.id.toString(),
  });
});
