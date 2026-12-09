// Test tích hợp chứng minh test factory và schema tạm cô lập hoạt động trên PostgreSQL 17 thật
// mà không phụ thuộc dữ liệu seed (T-017).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createPrismaClient } from "../client";
import { createTestDatabase } from "../testing";

import {
  createAuthSession,
  createConsentRecord,
  createEmailDomain,
  createIsolatedTestDatabase,
  createTestFactories,
  createUniversity,
  createUser,
  type IsolatedTestDatabase,
  type TestFactories,
} from "./factories";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let db: IsolatedTestDatabase;
let factories: TestFactories;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t017");
  factories = createTestFactories(db.prisma);
}, 120_000);

beforeEach(async () => {
  await db.reset();
});

afterAll(async () => {
  await db?.drop();
});

describe("test factories và cô lập schema (T-017)", () => {
  it("schema tạm ban đầu trống hoàn toàn, không phụ thuộc seed", async () => {
    const counts = await Promise.all([
      db.prisma.university.count(),
      db.prisma.emailDomain.count(),
      db.prisma.user.count(),
      db.prisma.authSession.count(),
      db.prisma.consentRecord.count(),
    ]);

    expect(counts).toEqual([0, 0, 0, 0, 0]);
  });

  it("tạo đủ 5 thực thể hợp lệ, user mặc định UNVERIFIED (QT1), tự xử lý FK và sinh UUIDv7", async () => {
    const university = await factories.university();
    const emailDomainWithAutoUni = await factories.emailDomain();
    const emailDomainWithExplicitUni = await factories.emailDomain({
      universityId: university.id,
      provider: "MICROSOFT",
      accountType: "STAFF",
    });
    const defaultUser = await factories.user();
    expect(defaultUser.verificationStatus).toBe("UNVERIFIED");

    const verifiedStudent = await factories.user({
      universityId: university.id,
      studentCode: "102210001",
      schoolEmail: "sv.test@sv1.dut.udn.vn",
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: new Date(),
    });
    const sessionAutoUser = await factories.authSession();
    const sessionForUser = await factories.authSession({
      userId: verifiedStudent.id,
      idleTimeoutMinutes: 30,
      revokedReason: "LOGOUT",
    });
    const consentAutoUser = await factories.consentRecord();
    const consentForUser = await factories.consentRecord({
      userId: verifiedStudent.id,
      purpose: "STUDENT_CODE",
      policyVersion: "2026-12",
    });

    for (const id of [
      university.id,
      emailDomainWithAutoUni.id,
      emailDomainWithExplicitUni.id,
      defaultUser.id,
      verifiedStudent.id,
      sessionAutoUser.id,
      sessionForUser.id,
      consentAutoUser.id,
      consentForUser.id,
    ]) {
      expect(id).toMatch(UUID_V7);
    }

    expect(emailDomainWithAutoUni.universityId).not.toBe(university.id);
    expect(emailDomainWithExplicitUni.universityId).toBe(university.id);
    expect(verifiedStudent.verificationStatus).toBe("DOMAIN_VERIFIED");
    expect(sessionForUser.userId).toBe(verifiedStudent.id);
    expect(consentForUser.userId).toBe(verifiedStudent.id);
    expect(consentForUser.purpose).toBe("STUDENT_CODE");
  });

  it("regression F-01: hai createTestFactories mới hoàn toàn tạo consentRecord cùng userId và purpose không bị trùng", async () => {
    const user = await factories.user();
    // Cả hai instance đều mới tinh, chưa gọi bất kỳ factory nào trước đó (n = 1 ở cả hai).
    const freshA = createTestFactories(db.prisma);
    const freshB = createTestFactories(db.prisma);

    const [cA, cB] = await Promise.all([
      freshA.consentRecord({ userId: user.id, purpose: "CORE_PROCESSING" }),
      freshB.consentRecord({ userId: user.id, purpose: "CORE_PROCESSING" }),
    ]);

    expect(cA.policyVersion).not.toBe(cB.policyVersion);
    expect(cA.policyVersion).toContain(freshA.sequence.namespace);
    expect(cB.policyVersion).toContain(freshB.sequence.namespace);
    expect(cA.policyVersion.length).toBeLessThanOrEqual(20);
    expect(cB.policyVersion.length).toBeLessThanOrEqual(20);
  });

  it("gọi lặp lại và dùng nhiều instance factory song song không bị trùng khóa UNIQUE", async () => {
    const otherFactories = createTestFactories(db.prisma);

    const [u1, u2, u3] = await Promise.all([
      factories.university(),
      otherFactories.university(),
      createUniversity(db.prisma),
    ]);
    expect(new Set([u1.code, u2.code, u3.code]).size).toBe(3);

    const [d1, d2, d3] = await Promise.all([
      factories.emailDomain({ universityId: u1.id }),
      otherFactories.emailDomain({ universityId: u1.id }),
      createEmailDomain(db.prisma, { universityId: u1.id }),
    ]);
    expect(new Set([d1.domain, d2.domain, d3.domain]).size).toBe(3);

    const [usr1, usr2, usr3] = await Promise.all([
      factories.user(),
      otherFactories.user(),
      createUser(db.prisma),
    ]);
    expect(new Set([usr1.email, usr2.email, usr3.email]).size).toBe(3);

    const [s1, s2, s3] = await Promise.all([
      factories.authSession({ userId: usr1.id }),
      otherFactories.authSession({ userId: usr1.id }),
      createAuthSession(db.prisma, { userId: usr1.id }),
    ]);
    expect(new Set([s1.tokenHash, s2.tokenHash, s3.tokenHash]).size).toBe(3);

    const [c1, c2] = await Promise.all([
      factories.consentRecord({ userId: usr1.id }),
      createConsentRecord(db.prisma, { userId: usr1.id }),
    ]);
    expect(c1.policyVersion).not.toBe(c2.policyVersion);
  });

  it("tương thích Prisma transaction, reset() không dùng CASCADE vẫn dọn sạch bảng ứng dụng và giữ nguyên _prisma_migrations lẫn schema khác", async () => {
    const siblingDb = await createIsolatedTestDatabase("it_t017_sibling");
    try {
      const siblingFactories = createTestFactories(siblingDb.prisma);
      const siblingUser = await siblingFactories.user();

      const migrationsBefore = await db.prisma.$queryRawUnsafe<{ migration_name: string }[]>(
        `SELECT migration_name FROM "${db.schemaName}"."_prisma_migrations" ORDER BY migration_name`,
      );
      expect(migrationsBefore.length).toBeGreaterThan(0);

      await db.prisma.$transaction(async (tx) => {
        const txFactories = createTestFactories(tx);
        const uni = await txFactories.university();
        await txFactories.emailDomain({ universityId: uni.id });
        const user = await txFactories.user({ universityId: uni.id });
        await txFactories.authSession({ userId: user.id });
        await txFactories.consentRecord({ userId: user.id });
      });

      await db.reset();

      // Mọi bảng ứng dụng trong db đều trống
      expect(
        await Promise.all([
          db.prisma.university.count(),
          db.prisma.emailDomain.count(),
          db.prisma.user.count(),
          db.prisma.authSession.count(),
          db.prisma.consentRecord.count(),
        ]),
      ).toEqual([0, 0, 0, 0, 0]);

      // _prisma_migrations trong db vẫn nguyên vẹn
      const migrationsAfter = await db.prisma.$queryRawUnsafe<{ migration_name: string }[]>(
        `SELECT migration_name FROM "${db.schemaName}"."_prisma_migrations" ORDER BY migration_name`,
      );
      expect(migrationsAfter).toEqual(migrationsBefore);

      // Schema anh em không hề bị ảnh hưởng
      const stillExists = await siblingDb.prisma.user.findUnique({
        where: { id: siblingUser.id },
      });
      expect(stillExists?.id).toBe(siblingUser.id);
    } finally {
      await siblingDb.drop();
    }
  });

  it("drop() chỉ xóa schema tạm mục tiêu, an toàn khi gọi lặp lại và không tác động schema khác", async () => {
    const [tempDb, siblingDb] = await Promise.all([
      createIsolatedTestDatabase("it_t017_drop"),
      createIsolatedTestDatabase("it_t017_keep"),
    ]);

    try {
      const tempFactories = createTestFactories(tempDb.prisma);
      const siblingFactories = createTestFactories(siblingDb.prisma);
      await tempFactories.user();
      const keptUser = await siblingFactories.user();

      await tempDb.drop();
      await tempDb.drop(); // idempotent

      await expect(tempDb.reset()).rejects.toThrow(/sau khi đã drop/);

      const inspector = createPrismaClient(process.env.DATABASE_URL!);
      try {
        const rows = await inspector.$queryRawUnsafe<{ schema_name: string }[]>(
          `SELECT schema_name FROM information_schema.schemata WHERE schema_name = ANY($1)`,
          [tempDb.schemaName, siblingDb.schemaName],
        );
        expect(rows.map((r) => r.schema_name)).toEqual([siblingDb.schemaName]);
      } finally {
        await inspector.$disconnect();
      }

      // Dữ liệu trong siblingDb vẫn còn nguyên
      expect(await siblingDb.prisma.user.findUnique({ where: { id: keptUser.id } })).not.toBeNull();
    } finally {
      await siblingDb.drop();
    }
  });

  it("createTestDatabase (@ud-nexus/db/testing) dùng chung implementation với factories và dọn sạch schema", async () => {
    const sharedDb = await createTestDatabase("it_t017_unified");
    try {
      const sharedFactories = createTestFactories(sharedDb.prisma);
      const session = await sharedFactories.authSession();
      expect(session.id).toMatch(UUID_V7);
    } finally {
      await sharedDb.drop();
      await sharedDb.drop(); // idempotent
    }

    const inspector = createPrismaClient(process.env.DATABASE_URL!);
    try {
      const rows = await inspector.$queryRawUnsafe<{ schema_name: string }[]>(
        `SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1`,
        sharedDb.schemaName,
      );
      expect(rows).toEqual([]);
    } finally {
      await inspector.$disconnect();
    }
  });
});
