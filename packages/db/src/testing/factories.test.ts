// Test đơn vị cho builder, sequence và các guard an toàn của test factory (T-017) — không cần PostgreSQL.
import { describe, expect, it, vi } from "vitest";

import { createTestDatabase } from "../testing";

import {
  createTestDatabaseHandle,
  runWithSchemaCleanup,
  sanitizeDatabaseError,
  type TestDatabasePrismaHandle,
} from "./database";
import {
  assertNotProduction,
  buildAuthSessionInput,
  buildConsentRecordInput,
  buildEmailDomainInput,
  buildUniversityInput,
  buildUserInput,
  createIsolatedTestDatabase,
  createTestSequence,
  quoteSqlIdentifier,
  validateTestSchemaPrefix,
} from "./factories";

const SHA256_HEX = /^[0-9a-f]{64}$/;
const DEFAULT_NAMESPACE = /^[0-9a-f]{8}$/;

describe("createTestSequence và các pure builder", () => {
  it("sinh giá trị mặc định hợp lệ, nhất quán QT1 và không trùng giữa các lần gọi liên tiếp", () => {
    const seq = createTestSequence();
    expect(seq.namespace).toMatch(DEFAULT_NAMESPACE);

    const u1 = buildUniversityInput({}, seq);
    const u2 = buildUniversityInput({}, seq);
    expect(u1.code).toBe(u1.code.toUpperCase());
    expect(u1.code.length).toBeLessThanOrEqual(20);
    expect(u1.code).not.toBe(u2.code);

    const d1 = buildEmailDomainInput("uni-1", {}, seq);
    const d2 = buildEmailDomainInput("uni-1", {}, seq);
    expect(d1.domain).toBe(d1.domain.toLowerCase());
    expect(d1.domain).not.toBe(d2.domain);
    expect(d1.accountType).toBe("STUDENT");
    expect(d1.provider).toBe("GOOGLE");

    const usr1 = buildUserInput({}, seq);
    const usr2 = buildUserInput({}, seq);
    expect(usr1.email).toBe(usr1.email.toLowerCase());
    expect(usr1.email).not.toBe(usr2.email);
    expect(usr1.providerSubject).not.toBe(usr2.providerSubject);
    // F-02: mặc định UNVERIFIED để nhất quán QT1 khi chưa có thông tin xác minh.
    expect(usr1.verificationStatus).toBe("UNVERIFIED");

    const s1 = buildAuthSessionInput("user-1", {}, seq);
    const s2 = buildAuthSessionInput("user-1", {}, seq);
    expect(s1.tokenHash).toMatch(SHA256_HEX);
    expect(s1.csrfSecretHash).toMatch(SHA256_HEX);
    expect(s1.tokenHash).not.toBe(s2.tokenHash);
    expect(new Date(s1.absoluteExpiresAt).getTime()).toBeGreaterThanOrEqual(
      new Date(s1.expiresAt).getTime(),
    );

    const c1 = buildConsentRecordInput("user-1", {}, seq);
    const c2 = buildConsentRecordInput("user-1", {}, seq);
    expect(c1.purpose).toBe("CORE_PROCESSING");
    expect(c1.policyVersion).toContain(seq.namespace);
    expect(c1.policyVersion.length).toBeLessThanOrEqual(20);
    expect(c1.policyVersion).not.toBe(c2.policyVersion);
  });

  it("tách biệt giá trị giữa hai TestSequence mới hoàn toàn (bao gồm consent policyVersion)", () => {
    const seqA = createTestSequence();
    const seqB = createTestSequence();

    // F-01: hai instance mới đều gọi lần đầu (n = 1) nhưng policyVersion vẫn khác nhau và <= 20 ký tự.
    const cA = buildConsentRecordInput("same-user", { purpose: "CORE_PROCESSING" }, seqA);
    const cB = buildConsentRecordInput("same-user", { purpose: "CORE_PROCESSING" }, seqB);
    expect(cA.policyVersion).not.toBe(cB.policyVersion);
    expect(cA.policyVersion.length).toBeLessThanOrEqual(20);
    expect(cB.policyVersion.length).toBeLessThanOrEqual(20);

    expect(buildUniversityInput({}, seqA).code).not.toBe(buildUniversityInput({}, seqB).code);
    expect(buildUserInput({}, seqA).email).not.toBe(buildUserInput({}, seqB).email);
    expect(buildAuthSessionInput("u", {}, seqA).tokenHash).not.toBe(
      buildAuthSessionInput("u", {}, seqB).tokenHash,
    );
  });

  it("giữ đúng overrides và tự điều chỉnh absoluteExpiresAt >= expiresAt khi chỉ override expiresAt", () => {
    const seq = createTestSequence("Ovr1");
    expect(seq.namespace).toBe("ovr1");
    const farFuture = new Date("2030-01-01T00:00:00Z");

    const session = buildAuthSessionInput("user-1", { expiresAt: farFuture }, seq);
    expect(new Date(session.expiresAt).getTime()).toBe(farFuture.getTime());
    expect(new Date(session.absoluteExpiresAt).getTime()).toBeGreaterThanOrEqual(
      farFuture.getTime(),
    );

    const user = buildUserInput(
      {
        email: "custom@udn.test",
        systemRole: "ADMIN",
        verificationStatus: "MANUALLY_VERIFIED",
      },
      seq,
    );
    expect(user.email).toBe("custom@udn.test");
    expect(user.systemRole).toBe("ADMIN");
    expect(user.verificationStatus).toBe("MANUALLY_VERIFIED");
  });

  it("từ chối namespace tùy chỉnh không hợp lệ thay vì âm thầm lược ký tự", () => {
    expect(() => createTestSequence("")).toThrow(/namespace/);
    expect(() => createTestSequence("foo-1")).toThrow(/namespace/);
    expect(() => createTestSequence("foo_1")).toThrow(/namespace/);
    expect(() => createTestSequence("a b")).toThrow(/namespace/);
    expect(() => createTestSequence("12345678901")).toThrow(/namespace/);
  });
});

describe("guard an toàn và escape identifier cho database helper", () => {
  it("chấp nhận prefix hợp lệ và chặn public, pg_* hoặc ký tự lạ", () => {
    expect(() => validateTestSchemaPrefix("it_t017")).not.toThrow();
    expect(() => validateTestSchemaPrefix("public")).toThrow(/Prefix schema tạm không hợp lệ/);
    expect(() => validateTestSchemaPrefix("pg_catalog")).toThrow(/Prefix schema tạm không hợp lệ/);
    expect(() => validateTestSchemaPrefix("UpperCase")).toThrow(/Prefix schema tạm không hợp lệ/);
    expect(() => validateTestSchemaPrefix("bad-dash")).toThrow(/Prefix schema tạm không hợp lệ/);
    expect(() => validateTestSchemaPrefix("")).toThrow(/Prefix schema tạm không hợp lệ/);
  });

  it("escape SQL identifier đúng chuẩn PostgreSQL", () => {
    expect(quoteSqlIdentifier("it_t017_abc")).toBe('"it_t017_abc"');
    expect(quoteSqlIdentifier('weird"name')).toBe('"weird""name"');
  });

  it("từ chối chạy khi NODE_ENV=production", async () => {
    expect(() => assertNotProduction({ NODE_ENV: "production" })).toThrow(/NODE_ENV=production/);
    expect(() => assertNotProduction({ NODE_ENV: "test" })).not.toThrow();

    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await expect(createIsolatedTestDatabase("it_prod_guard")).rejects.toThrow(
        /NODE_ENV=production/,
      );
      // createTestDatabase (@ud-nexus/db/testing) ủy quyền sang cùng implementation nên thừa hưởng guard.
      await expect(createTestDatabase("it_prod_guard")).rejects.toThrow(/NODE_ENV=production/);
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
  });

  it("createTestDatabase thừa hưởng kiểm tra prefix chặn public/pg_*", async () => {
    await expect(createTestDatabase("public")).rejects.toThrow(/Prefix schema tạm không hợp lệ/);
    await expect(createTestDatabase("pg_temp")).rejects.toThrow(/Prefix schema tạm không hợp lệ/);
  });

  it("sanitizeDatabaseError ẩn mật khẩu và chuỗi kết nối PostgreSQL", () => {
    const redacted = sanitizeDatabaseError(
      new Error(
        "connect failed: postgresql://udnexus:super-secret@localhost:5432/udnexus?schema=it_1",
      ),
    );
    expect(redacted).not.toContain("super-secret");
    expect(redacted).toContain("postgresql://***");

    const redactedShort = sanitizeDatabaseError("postgres://admin:topsecret@db.internal:5432/prod");
    expect(redactedShort).not.toContain("topsecret");
    expect(redactedShort).toContain("postgresql://***");
  });

  it("runWithSchemaCleanup ném lỗi gốc đã ẩn bí mật khi cleanup thành công và AggregateError khi cleanup cũng lỗi", async () => {
    const cleanupOk = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    await expect(
      runWithSchemaCleanup(
        "it_fail_1",
        () =>
          Promise.reject(
            new Error("migrate failed at postgresql://u:secret-pass@localhost:5432/db"),
          ),
        cleanupOk,
      ),
    ).rejects.toThrow(/it_fail_1.*postgresql:\/\/\*\*\*/);
    expect(cleanupOk).toHaveBeenCalledTimes(1);

    let caught: unknown;
    try {
      await runWithSchemaCleanup(
        "it_fail_2",
        () =>
          Promise.reject(new Error("deploy failed: postgresql://u:orig-secret@localhost:5432/db")),
        () => Promise.reject(new Error("drop failed: postgres://u:clean-secret@localhost:5432/db")),
      );
    } catch (error: unknown) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AggregateError);
    const agg = caught as AggregateError;
    expect(agg.message).toContain("it_fail_2");
    expect(agg.errors).toHaveLength(2);
    const combined = [agg.message, ...agg.errors.map((e: unknown) => String(e))].join("\n");
    expect(combined).toContain("deploy failed");
    expect(combined).toContain("drop failed");
    expect(combined).not.toContain("orig-secret");
    expect(combined).not.toContain("clean-secret");
  });

  it("drop() chỉ đặt dropped = true sau khi DROP SCHEMA thành công và cho phép thử lại khi lỗi", async () => {
    const executeMock = vi
      .fn<TestDatabasePrismaHandle["$executeRawUnsafe"]>()
      .mockRejectedValueOnce(new Error("lock timeout"))
      .mockResolvedValue(0);
    const disconnectMock = vi
      .fn<TestDatabasePrismaHandle["$disconnect"]>()
      .mockResolvedValue(undefined);
    const queryMock = vi.fn().mockResolvedValue([]);

    const handle = createTestDatabaseHandle(
      {
        $executeRawUnsafe: executeMock,
        $queryRawUnsafe: <T = unknown>(query: string, ...values: unknown[]) =>
          queryMock(query, ...values) as Promise<T>,
        $disconnect: disconnectMock,
      },
      "it_retry_drop",
    );

    // Lần 1 DROP lỗi: vẫn gọi $disconnect, không đánh dấu dropped = true.
    await expect(handle.drop()).rejects.toThrow(/lock timeout/);
    expect(disconnectMock).toHaveBeenCalledTimes(1);
    await expect(handle.reset()).resolves.toBeUndefined();

    // Lần 2 DROP thành công: đánh dấu dropped = true; lần 3 là no-op.
    await expect(handle.drop()).resolves.toBeUndefined();
    expect(executeMock).toHaveBeenCalledTimes(2);
    expect(disconnectMock).toHaveBeenCalledTimes(2);

    await expect(handle.drop()).resolves.toBeUndefined();
    expect(executeMock).toHaveBeenCalledTimes(2);
    await expect(handle.reset()).rejects.toThrow(/sau khi đã drop/);
  });

  it("drop() giữ cả lỗi DROP SCHEMA và lỗi $disconnect mà không lộ bí mật", async () => {
    const handle = createTestDatabaseHandle(
      {
        $executeRawUnsafe: vi
          .fn<TestDatabasePrismaHandle["$executeRawUnsafe"]>()
          .mockRejectedValueOnce(new Error("drop err postgresql://u:drop-sec@localhost:5432/db")),
        $queryRawUnsafe: <T = unknown>() => Promise.resolve([] as unknown as T),
        $disconnect: vi
          .fn<TestDatabasePrismaHandle["$disconnect"]>()
          .mockRejectedValueOnce(new Error("disc err postgres://u:disc-sec@localhost:5432/db")),
      },
      "it_both_fail",
    );

    let caught: unknown;
    try {
      await handle.drop();
    } catch (error: unknown) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AggregateError);
    const agg = caught as AggregateError;
    const text = [agg.message, ...agg.errors.map((e: unknown) => String(e))].join("\n");
    expect(text).toContain("it_both_fail");
    expect(text).toContain("drop err");
    expect(text).toContain("disc err");
    expect(text).not.toContain("drop-sec");
    expect(text).not.toContain("disc-sec");
  });

  it("báo lỗi rõ khi thiếu DATABASE_URL", async () => {
    const previousUrl = process.env.DATABASE_URL;
    const previousNodeEnv = process.env.NODE_ENV;
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    try {
      await expect(createIsolatedTestDatabase("it_missing_url")).rejects.toThrow(
        /Thiếu DATABASE_URL/,
      );
    } finally {
      if (previousUrl !== undefined) process.env.DATABASE_URL = previousUrl;
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
  });
});
