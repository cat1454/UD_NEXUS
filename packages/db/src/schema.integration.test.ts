// Test tích hợp schema nhóm tài khoản (T-011) trên PostgreSQL thật.
// Mỗi lần chạy tạo một schema tạm, áp migration bằng `prisma migrate deploy`, chạy seed rồi xóa schema.
// Cần DATABASE_URL (tự nạp từ .env ở gốc repo, xem vitest.integration.config.ts).
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient, type PrismaClient } from "./client";
import { DEMO_ACCOUNTS } from "./seed/demo-accounts";
import { REFERENCE_DATA } from "./seed/reference-data";
import { seedDatabase } from "./seed/seed";

const run = promisify(execFile);
const packageDir = fileURLToPath(new URL("..", import.meta.url));
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const baseUrl = process.env.DATABASE_URL;
if (!baseUrl) {
  throw new Error(
    "Thiếu DATABASE_URL cho test tích hợp. Chạy `docker compose up -d postgres` và tạo .env từ .env.example.",
  );
}

const schemaName = `it_t011_${randomBytes(4).toString("hex")}`;
const testUrl = (() => {
  const url = new URL(baseUrl);
  url.searchParams.set("schema", schemaName);
  return url.toString();
})();

async function prismaCli(args: readonly string[]) {
  // shell: true để Windows tìm được prisma.cmd; đối số đều là hằng trong test, không có đầu vào ngoài.
  return run("pnpm", ["exec", "prisma", ...args], {
    cwd: packageDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    shell: process.platform === "win32",
  });
}

let prisma: PrismaClient;

beforeAll(async () => {
  await prismaCli(["migrate", "deploy"]);
  prisma = createPrismaClient(testUrl);
}, 120_000);

afterAll(async () => {
  if (prisma) {
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    await prisma.$disconnect();
  }
});

/** Tên bảng kèm schema tạm: adapter chỉ gắn schema cho truy vấn Prisma tự sinh, không cho SQL thô. */
const table = (name: string) => `"${schemaName}"."${name}"`;

/** Chạy một câu SQL thô và trả về thông báo lỗi PostgreSQL (rỗng nếu không lỗi). */
async function sqlError(sql: string): Promise<string> {
  try {
    await prisma.$executeRawUnsafe(sql);
    return "";
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}

let userCounter = 0;
async function createUser(overrides: Record<string, unknown> = {}) {
  userCounter += 1;
  return prisma.user.create({
    data: {
      email: `it.user${userCounter}@example.com`,
      fullName: `Người dùng thử ${userCounter}`,
      authProvider: "GOOGLE",
      providerSubject: `it:${userCounter}`,
      verificationStatus: "UNVERIFIED",
      ...overrides,
    },
  });
}

describe("migration nhóm tài khoản", () => {
  it("khớp hoàn toàn với schema.prisma (không drift)", async () => {
    const result = await prismaCli([
      "migrate",
      "diff",
      "--from-config-datasource",
      "--to-schema",
      "prisma/schema.prisma",
      "--exit-code",
    ]);

    expect(result.stdout).not.toMatch(/\[\+\]|\[-\]|\[\*\]/);
  });

  it("tạo đủ 5 bảng của T-011", async () => {
    const rows = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = $1 AND table_name <> '_prisma_migrations' ORDER BY table_name`,
      schemaName,
    );

    expect(rows.map((r) => r.table_name)).toEqual(
      expect.arrayContaining([
        "auth_sessions",
        "consent_records",
        "email_domains",
        "universities",
        "users",
      ]),
    );
  });

  it("có các chỉ mục LOWER() viết tay (drift test không thấy được chúng)", async () => {
    const rows = await prisma.$queryRawUnsafe<{ indexname: string; indexdef: string }[]>(
      `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = ANY($2)`,
      schemaName,
      ["ux_email_domains_domain", "ux_users_email", "ux_users_school_email"],
    );
    const definitions = new Map(rows.map((r) => [r.indexname, r.indexdef]));

    expect(definitions.get("ux_email_domains_domain")).toMatch(/UNIQUE.*lower\(\(domain\)/i);
    expect(definitions.get("ux_users_email")).toMatch(/UNIQUE.*lower\(\(email\)/i);
    expect(definitions.get("ux_users_school_email")).toMatch(
      /UNIQUE.*lower\(\(school_email\).*WHERE.*school_email IS NOT NULL/i,
    );
  });
});

describe("seed ĐHĐN", () => {
  it("không bật tài khoản mẫu thì chỉ ghi danh mục trường và tên miền", async () => {
    await seedDatabase(prisma, { includeDemoAccounts: false });

    expect(await prisma.university.count()).toBe(REFERENCE_DATA.universities.length);
    expect(await prisma.emailDomain.count()).toBe(REFERENCE_DATA.emailDomains.length);
    expect(await prisma.user.count()).toBe(0);
  });

  it("không ghi đè tên miền Admin đã tắt khi seed lại (A02)", async () => {
    await prisma.emailDomain.updateMany({
      where: { domain: "vku.udn.vn" },
      data: { isActive: false },
    });

    await seedDatabase(prisma, { includeDemoAccounts: false });

    const vku = await prisma.emailDomain.findFirstOrThrow({ where: { domain: "vku.udn.vn" } });
    expect(vku.isActive).toBe(false);
    await prisma.emailDomain.update({ where: { id: vku.id }, data: { isActive: true } });
  });

  it("chạy lại nhiều lần không nhân bản dữ liệu", async () => {
    await seedDatabase(prisma, { includeDemoAccounts: true });
    await seedDatabase(prisma, { includeDemoAccounts: true });

    expect(await prisma.university.count()).toBe(REFERENCE_DATA.universities.length);
    expect(await prisma.emailDomain.count()).toBe(REFERENCE_DATA.emailDomains.length);
    expect(await prisma.user.count()).toBe(DEMO_ACCOUNTS.length);
    expect(await prisma.consentRecord.count()).toBe(DEMO_ACCOUNTS.length);
  });

  it("có tài khoản mẫu cho mọi vai trò hệ thống", async () => {
    const roles = await prisma.user.groupBy({ by: ["systemRole"], _count: true });

    expect(roles.map((r) => r.systemRole).sort()).toEqual(["ADMIN", "STAFF", "STUDENT"]);
  });

  it("gắn người xác minh cho tài khoản MANUALLY_VERIFIED", async () => {
    const manual = await prisma.user.findMany({
      where: { verificationStatus: "MANUALLY_VERIFIED" },
      include: { verifiedBy: true },
    });

    expect(manual.length).toBeGreaterThan(0);
    for (const user of manual) {
      expect(user.verifiedBy?.systemRole, user.email).toBe("ADMIN");
      expect(user.verifiedAt, user.email).not.toBeNull();
    }
  });

  it("sinh khóa chính UUIDv7", async () => {
    const university = await prisma.university.findFirstOrThrow();
    const user = await prisma.user.findFirstOrThrow();

    expect(university.id).toMatch(UUID_V7);
    expect(user.id).toMatch(UUID_V7);
  });
});

describe("ràng buộc universities và email_domains", () => {
  it("từ chối mã trường viết thường", async () => {
    expect(
      await sqlError(
        `INSERT INTO ${table("universities")} (id, code, name) VALUES (gen_random_uuid(), 'abc', 'X')`,
      ),
    ).toMatch(/universities_code_uppercase/);
  });

  it("từ chối tên miền có chữ hoa và account_type ngoài STUDENT/STAFF", async () => {
    const dut = await prisma.university.findUniqueOrThrow({ where: { code: "DUT" } });
    const insert = (domain: string, accountType: string) =>
      sqlError(
        `INSERT INTO ${table("email_domains")} (id, university_id, domain, account_type, provider)
         VALUES (gen_random_uuid(), '${dut.id}', '${domain}', '${accountType}', 'GOOGLE')`,
      );

    expect(await insert("Upper.udn.vn", "STUDENT")).toMatch(/email_domains_domain_lowercase/);
    expect(await insert("mixed.udn.vn", "MIXED")).toMatch(/email_domains_account_type_check/);
    expect(await insert("sv1.dut.udn.vn", "STUDENT")).toMatch(/ux_email_domains_domain/);
  });

  it("không xóa được trường khi còn tên miền (RESTRICT)", async () => {
    await expect(prisma.university.delete({ where: { code: "DUT" } })).rejects.toThrow();
  });
});

describe("ràng buộc users", () => {
  it("từ chối system_role và verification_status ngoài danh sách", async () => {
    await expect(createUser({ systemRole: "ROOT" })).rejects.toThrow(/users_system_role_check/);
    await expect(createUser({ verificationStatus: "OK" })).rejects.toThrow(
      /users_verification_status_check/,
    );
  });

  it("từ chối email có chữ hoa", async () => {
    await expect(createUser({ email: "Hoa@example.com" })).rejects.toThrow(/users_email_lowercase/);
  });

  it("một email trường chỉ xác minh cho một tài khoản (409 SCHOOL_EMAIL_TAKEN ở tầng API)", async () => {
    await createUser({ schoolEmail: "it.trung@sv1.dut.udn.vn" });

    await expect(createUser({ schoolEmail: "it.trung@sv1.dut.udn.vn" })).rejects.toThrow(
      /ux_users_school_email|Unique constraint/,
    );
    await expect(createUser()).resolves.toBeDefined();
    await expect(createUser()).resolves.toBeDefined();
  });

  it("MSSV không trùng trong cùng trường, được trùng giữa hai trường", async () => {
    const [dut, vku] = await Promise.all([
      prisma.university.findUniqueOrThrow({ where: { code: "DUT" } }),
      prisma.university.findUniqueOrThrow({ where: { code: "VKU" } }),
    ]);
    await createUser({ universityId: dut.id, studentCode: "IT-0001" });

    await expect(
      createUser({ universityId: vku.id, studentCode: "IT-0001" }),
    ).resolves.toBeDefined();
    await expect(createUser({ universityId: dut.id, studentCode: "IT-0001" })).rejects.toThrow(
      /ux_users_student_code|Unique constraint/,
    );
    // Chưa khai báo MSSV (NULL) thì nhiều tài khoản cùng trường vẫn hợp lệ.
    await expect(createUser({ universityId: dut.id })).resolves.toBeDefined();
    await expect(createUser({ universityId: dut.id })).resolves.toBeDefined();
  });

  it("xóa người xác minh thì verified_by_id và updated_by_id về NULL (SET NULL)", async () => {
    const verifier = await createUser({ systemRole: "ADMIN" });
    const verified = await createUser({ verifiedById: verifier.id });
    const domain = await prisma.emailDomain.findFirstOrThrow({ where: { domain: "vku.udn.vn" } });
    await prisma.emailDomain.update({
      where: { id: domain.id },
      data: { updatedById: verifier.id },
    });

    await prisma.user.delete({ where: { id: verifier.id } });

    const [user, refreshedDomain] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: verified.id } }),
      prisma.emailDomain.findUniqueOrThrow({ where: { id: domain.id } }),
    ]);
    expect(user.verifiedById).toBeNull();
    expect(refreshedDomain.updatedById).toBeNull();
  });
});

describe("ràng buộc auth_sessions và consent_records", () => {
  const hash = (char: string) => char.repeat(64);

  it("xóa người dùng thì xóa phiên (CASCADE)", async () => {
    const user = await createUser();
    const now = new Date();
    await prisma.authSession.create({
      data: {
        userId: user.id,
        tokenHash: hash("a"),
        csrfSecretHash: hash("b"),
        lastSeenAt: now,
        expiresAt: now,
        absoluteExpiresAt: now,
      },
    });

    await prisma.user.delete({ where: { id: user.id } });

    expect(await prisma.authSession.count({ where: { userId: user.id } })).toBe(0);
  });

  it("từ chối absolute_expires_at sớm hơn expires_at và revoked_reason lạ", async () => {
    const user = await createUser();
    const now = new Date();
    const later = new Date(now.getTime() + 60_000);
    const base = { userId: user.id, csrfSecretHash: hash("c"), lastSeenAt: now };

    await expect(
      prisma.authSession.create({
        data: { ...base, tokenHash: hash("d"), expiresAt: later, absoluteExpiresAt: now },
      }),
    ).rejects.toThrow(/auth_sessions_absolute_after_expires/);
    await expect(
      prisma.authSession.create({
        data: {
          ...base,
          tokenHash: hash("e"),
          expiresAt: now,
          absoluteExpiresAt: later,
          revokedReason: "BORED",
        },
      }),
    ).rejects.toThrow(/auth_sessions_revoked_reason_check/);
  });

  it("không xóa được người dùng còn bằng chứng chấp thuận (RESTRICT)", async () => {
    const user = await createUser();
    await prisma.consentRecord.create({
      data: {
        userId: user.id,
        purpose: "CORE_PROCESSING",
        policyVersion: "it",
        grantedAt: new Date(),
      },
    });

    await expect(prisma.user.delete({ where: { id: user.id } })).rejects.toThrow();
  });

  it("từ chối mục đích chấp thuận ngoài danh sách", async () => {
    const user = await createUser();

    await expect(
      prisma.consentRecord.create({
        data: { userId: user.id, purpose: "MARKETING", policyVersion: "it", grantedAt: new Date() },
      }),
    ).rejects.toThrow(/consent_records_purpose_check/);
  });
});
