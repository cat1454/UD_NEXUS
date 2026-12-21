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
import { createTestFactories, type TestFactories } from "./testing/factories";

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
let factories: TestFactories;

beforeAll(async () => {
  await prismaCli(["migrate", "deploy"]);
  prisma = createPrismaClient(testUrl);
  factories = createTestFactories(prisma);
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

describe("migration nhóm tài khoản", () => {
  it("khớp hoàn toàn với schema Prisma (không drift)", async () => {
    const result = await prismaCli([
      "migrate",
      "diff",
      "--from-config-datasource",
      "--to-schema",
      "prisma/schema",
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
    const existing = await factories.emailDomain();
    const insert = (domain: string, accountType: string) =>
      sqlError(
        `INSERT INTO ${table("email_domains")} (id, university_id, domain, account_type, provider)
         VALUES (gen_random_uuid(), '${existing.universityId}', '${domain}', '${accountType}', 'GOOGLE')`,
      );

    expect(await insert("Upper.udn.vn", "STUDENT")).toMatch(/email_domains_domain_lowercase/);
    expect(await insert("mixed.udn.vn", "MIXED")).toMatch(/email_domains_account_type_check/);
    expect(await insert(existing.domain, "STUDENT")).toMatch(/ux_email_domains_domain/);
  });

  it("không xóa được trường khi còn tên miền (RESTRICT)", async () => {
    const domain = await factories.emailDomain();
    await expect(prisma.university.delete({ where: { id: domain.universityId } })).rejects.toThrow(
      /email_domains_university_id_fkey/,
    );
  });
});

describe("ràng buộc users", () => {
  it("từ chối system_role và verification_status ngoài danh sách", async () => {
    await expect(factories.user({ systemRole: "ROOT" })).rejects.toThrow(/users_system_role_check/);
    await expect(factories.user({ verificationStatus: "OK" })).rejects.toThrow(
      /users_verification_status_check/,
    );
  });

  it("từ chối email có chữ hoa", async () => {
    await expect(factories.user({ email: "Hoa@example.com" })).rejects.toThrow(
      /users_email_lowercase/,
    );
  });

  it("một email trường chỉ xác minh cho một tài khoản (409 SCHOOL_EMAIL_TAKEN ở tầng API)", async () => {
    await factories.user({ schoolEmail: "it.trung@sv1.dut.udn.vn" });

    await expect(factories.user({ schoolEmail: "it.trung@sv1.dut.udn.vn" })).rejects.toThrow(
      /ux_users_school_email|Unique constraint/,
    );
    await expect(factories.user()).resolves.toBeDefined();
    await expect(factories.user()).resolves.toBeDefined();
  });

  it("MSSV không trùng trong cùng trường, được trùng giữa hai trường", async () => {
    const [uni1, uni2] = await Promise.all([factories.university(), factories.university()]);
    await factories.user({ universityId: uni1.id, studentCode: "IT-0001" });

    await expect(
      factories.user({ universityId: uni2.id, studentCode: "IT-0001" }),
    ).resolves.toBeDefined();
    await expect(factories.user({ universityId: uni1.id, studentCode: "IT-0001" })).rejects.toThrow(
      /ux_users_student_code|Unique constraint/,
    );
    // Chưa khai báo MSSV (NULL) thì nhiều tài khoản cùng trường vẫn hợp lệ.
    await expect(factories.user({ universityId: uni1.id })).resolves.toBeDefined();
    await expect(factories.user({ universityId: uni1.id })).resolves.toBeDefined();
  });

  it("xóa người xác minh thì verified_by_id và updated_by_id về NULL (SET NULL)", async () => {
    const verifier = await factories.user({ systemRole: "ADMIN" });
    const verified = await factories.user({ verifiedById: verifier.id });
    const domain = await factories.emailDomain({ updatedById: verifier.id });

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
  it("xóa người dùng thì xóa phiên (CASCADE)", async () => {
    const session = await factories.authSession();

    await prisma.user.delete({ where: { id: session.userId } });

    expect(await prisma.authSession.count({ where: { userId: session.userId } })).toBe(0);
  });

  it("từ chối absolute_expires_at sớm hơn expires_at và revoked_reason lạ", async () => {
    const user = await factories.user();
    const now = new Date();
    const later = new Date(now.getTime() + 60_000);

    await expect(
      factories.authSession({
        userId: user.id,
        lastSeenAt: now,
        expiresAt: later,
        absoluteExpiresAt: now,
      }),
    ).rejects.toThrow(/auth_sessions_absolute_after_expires/);
    await expect(
      factories.authSession({
        userId: user.id,
        lastSeenAt: now,
        expiresAt: now,
        absoluteExpiresAt: later,
        revokedReason: "BORED",
      }),
    ).rejects.toThrow(/auth_sessions_revoked_reason_check/);
  });

  it("không xóa được người dùng còn bằng chứng chấp thuận (RESTRICT)", async () => {
    const consent = await factories.consentRecord();

    await expect(prisma.user.delete({ where: { id: consent.userId } })).rejects.toThrow(
      /consent_records_user_id_fkey/,
    );
  });

  it("từ chối mục đích chấp thuận ngoài danh sách", async () => {
    await expect(factories.consentRecord({ purpose: "MARKETING" })).rejects.toThrow(
      /consent_records_purpose_check/,
    );
  });
});

describe("feed_connection_reads và saved_connection_reads (T-367)", () => {
  it("khóa (kênh, người), xóa kênh thì xóa mốc, không xóa được người còn mốc", async () => {
    const rows = await prisma.$queryRaw<{ table: string; column: string; rule: string | null }[]>`
      SELECT tc.table_name AS "table", kcu.column_name AS "column", rc.delete_rule AS rule
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
      LEFT JOIN information_schema.referential_constraints rc
        ON rc.constraint_name = tc.constraint_name AND rc.constraint_schema = tc.table_schema
      WHERE tc.table_schema = current_schema()
        AND tc.table_name IN ('feed_connection_reads', 'saved_connection_reads')
        AND tc.constraint_type IN ('PRIMARY KEY', 'FOREIGN KEY')
      ORDER BY 1, 2, 3`;
    for (const table of ["feed_connection_reads", "saved_connection_reads"]) {
      const own = rows.filter((row) => row.table === table);
      expect(own).toEqual(
        expect.arrayContaining([
          { table, column: "connection_id", rule: null },
          { table, column: "user_id", rule: null },
          { table, column: "connection_id", rule: "CASCADE" },
          { table, column: "user_id", rule: "RESTRICT" },
        ]),
      );
      expect(own).toHaveLength(4);
    }
  });
});

describe("feed_post_hides (T-366)", () => {
  it("mỗi người ẩn một bài một lần, xóa bài thì xóa theo, không xóa được người còn dòng ẩn", async () => {
    const author = await factories.user();
    const viewer = await factories.user();
    const post = await prisma.feedPost.create({
      data: { authorId: author.id, body: "Bài thử ẩn" },
    });
    await prisma.feedPostHide.create({ data: { userId: viewer.id, postId: post.id } });

    await expect(
      prisma.feedPostHide.create({ data: { userId: viewer.id, postId: post.id } }),
    ).rejects.toThrow();
    await expect(prisma.user.delete({ where: { id: viewer.id } })).rejects.toThrow(
      /feed_post_hides_user_id_fkey/,
    );

    await prisma.feedPost.delete({ where: { id: post.id } });
    expect(await prisma.feedPostHide.count({ where: { userId: viewer.id } })).toBe(0);
  });
});
