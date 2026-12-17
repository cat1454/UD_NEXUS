// Test tích hợp appendAuditLog (T-051): chuỗi băm audit_logs không rẽ nhánh khi ghi đồng thời.
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { appendAuditLog, toAuditCorrelationId } from "./audit-log";
import {
  createIsolatedTestDatabase,
  type IsolatedTestDatabase,
  createTestFactories,
} from "./testing/factories";

const GENESIS_HASH = "0".repeat(64);
const WRITERS = 8;
const ROWS_PER_WRITER = 3;

let db: IsolatedTestDatabase;
beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t051a");
}, 120_000);
beforeEach(async () => {
  await db.reset();
});
afterAll(async () => {
  await db?.drop();
});

async function actor() {
  return createTestFactories(db.prisma).user();
}

it("ghi tuần tự: dòng đầu nối với hash khởi tạo, các dòng sau nối đúng row_hash dòng trước", async () => {
  const user = await actor();
  const targetId = user.id;

  for (const action of ["A", "B", "C"]) {
    await db.prisma.$transaction((tx) =>
      appendAuditLog(tx, {
        actorId: user.id,
        actorRole: "LEAD",
        action,
        targetType: "ROUND",
        targetId,
      }),
    );
  }

  const rows = await db.prisma.auditLog.findMany({ orderBy: { id: "asc" } });
  expect(rows.map((row) => row.action)).toEqual(["A", "B", "C"]);
  expect(rows[0]?.prevHash).toBe(GENESIS_HASH);
  expect(rows[1]?.prevHash).toBe(rows[0]?.rowHash);
  expect(rows[2]?.prevHash).toBe(rows[1]?.rowHash);
});

it("nhiều giao dịch ghi đồng thời vẫn thành một chuỗi duy nhất, không rẽ nhánh", async () => {
  const user = await actor();
  const writes = Array.from({ length: WRITERS }, (_, writer) =>
    db.prisma.$transaction(async (tx) => {
      for (let n = 0; n < ROWS_PER_WRITER; n++) {
        await appendAuditLog(tx, {
          actorId: user.id,
          actorRole: "LEAD",
          action: `W${writer}`,
          targetType: "ROUND",
          targetId: user.id,
          afterData: { n },
        });
      }
    }),
  );

  await Promise.all(writes);

  const rows = await db.prisma.auditLog.findMany({ orderBy: { id: "asc" } });
  expect(rows).toHaveLength(WRITERS * ROWS_PER_WRITER);
  expect(rows[0]?.prevHash).toBe(GENESIS_HASH);
  rows.slice(1).forEach((row, index) => {
    expect(row.prevHash).toBe(rows[index]?.rowHash);
  });
  expect(new Set(rows.map((row) => row.prevHash)).size).toBe(rows.length);
  expect(new Set(rows.map((row) => row.rowHash)).size).toBe(rows.length);
});

it("giao dịch bị rollback không để lại dòng audit và không làm đứt chuỗi", async () => {
  const user = await actor();
  const entry = { actorId: user.id, actorRole: "LEAD", targetType: "ROUND", targetId: user.id };
  const now = new Date("2027-01-01T00:00:00.000Z");
  await db.prisma.$transaction((tx) =>
    appendAuditLog(tx, { ...entry, action: "KEEP1", createdAt: now }),
  );
  await expect(
    db.prisma.$transaction(async (tx) => {
      await appendAuditLog(tx, { ...entry, action: "LOST", createdAt: now });
      throw new Error("rollback");
    }),
  ).rejects.toThrow("rollback");
  await db.prisma.$transaction((tx) =>
    appendAuditLog(tx, { ...entry, action: "KEEP2", createdAt: now }),
  );

  const rows = await db.prisma.auditLog.findMany({ orderBy: { id: "asc" } });
  expect(rows.map((row) => row.action)).toEqual(["KEEP1", "KEEP2"]);
  expect(rows[1]?.prevHash).toBe(rows[0]?.rowHash);
});

it("correlationId dạng UUID được lưu, dạng khác (req_12345678) lưu null và không làm lỗi giao dịch", async () => {
  const user = await actor();
  const entry = { actorId: user.id, actorRole: "LEAD", targetType: "ROUND", targetId: user.id };
  const now = new Date("2027-01-01T00:00:00.000Z");
  const uuid = "0190a000-0000-7000-8000-000000000abc";

  for (const [action, correlationId] of [
    ["UUID", uuid.toUpperCase()],
    ["TEXT", "req_12345678"],
    ["NONE", undefined],
  ] as const) {
    await db.prisma.$transaction((tx) =>
      appendAuditLog(tx, {
        ...entry,
        action,
        correlationId: toAuditCorrelationId(correlationId),
        createdAt: now,
      }),
    );
  }

  const rows = await db.prisma.auditLog.findMany({ orderBy: { id: "asc" } });
  expect(rows.map((row) => row.correlationId)).toEqual([uuid, null, null]);
  expect(rows[2]?.prevHash).toBe(rows[1]?.rowHash);
});
