// Ghi dữ liệu seed vào CSDL. Chạy lại nhiều lần không nhân bản: mỗi bản ghi được tìm theo khóa tự nhiên
// (mã trường, tên miền, auth_provider + provider_subject).
// - Danh mục trường và tên miền: chỉ thêm bản ghi còn thiếu, không ghi đè thay đổi Admin đã làm (A02).
// - Tài khoản mẫu: đưa về đúng trạng thái mẫu mỗi lần seed để kịch bản thử luôn lặp lại được.
import { type Prisma, type PrismaClient } from "../generated/prisma/client";

import {
  ANON_RESTRICTION_DAYS,
  DEMO_ACCOUNTS,
  DEMO_CONSENT_POLICY_VERSION,
  type DemoAccount,
} from "./demo-accounts";
import { DEMO_COMPETITION_ACCOUNTS } from "./demo-competitions";
import { seedDemoCompetitions } from "./demo-competitions-seed";
import { REFERENCE_DATA, type ReferenceData } from "./reference-data";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SeedOptions {
  /** Có tạo tài khoản mẫu hay không. Production chỉ seed danh mục trường và tên miền. */
  readonly includeDemoAccounts: boolean;
  /** Có tạo cuộc thi mẫu (T-121) hay không. Cần bật cả tài khoản mẫu. */
  readonly includeDemoCompetitions?: boolean;
  /** Mốc thời gian ghi vào verified_at, granted_at; truyền vào để test cố định được. */
  readonly now?: Date;
}

export interface SeedSummary {
  readonly universities: number;
  readonly emailDomains: number;
  readonly demoAccounts: number;
  readonly demoCompetitions: number;
}

type Tx = Prisma.TransactionClient;

async function seedUniversities(tx: Tx, data: ReferenceData): Promise<Map<string, string>> {
  const idByCode = new Map<string, string>();
  for (const university of data.universities) {
    const row = await tx.university.upsert({
      where: { code: university.code },
      update: {},
      create: { code: university.code, name: university.name, isActive: university.isActive },
    });
    idByCode.set(row.code, row.id);
  }
  return idByCode;
}

function requireId(ids: ReadonlyMap<string, string>, key: string, label: string): string {
  const id = ids.get(key);
  if (id === undefined) throw new Error(`Seed: không tìm thấy ${label} "${key}".`);
  return id;
}

async function seedEmailDomains(
  tx: Tx,
  data: ReferenceData,
  universityIds: ReadonlyMap<string, string>,
): Promise<void> {
  for (const domain of data.emailDomains) {
    // Tên miền luôn là chữ thường (CHECK email_domains_domain_lowercase) nên so sánh bằng là đủ.
    const existing = await tx.emailDomain.findFirst({ where: { domain: domain.domain } });
    if (existing) continue;
    await tx.emailDomain.create({
      data: {
        domain: domain.domain,
        universityId: requireId(universityIds, domain.universityCode, "mã trường"),
        accountType: domain.accountType,
        provider: domain.provider,
        isActive: domain.isActive,
      },
    });
  }
}

function demoUserFields(
  account: DemoAccount,
  universityIds: ReadonlyMap<string, string>,
  userIds: ReadonlyMap<string, string>,
  now: Date,
) {
  const verifiedById = account.verifiedByKey
    ? requireId(userIds, account.verifiedByKey, "người xác minh")
    : null;
  return {
    email: account.email,
    schoolEmail: account.schoolEmail ?? null,
    fullName: account.fullName,
    systemRole: account.systemRole,
    universityId: account.universityCode
      ? requireId(universityIds, account.universityCode, "mã trường")
      : null,
    studentCode: account.studentCode ?? null,
    verificationStatus: account.verificationStatus,
    verifiedById,
    accountStatus: account.accountStatus,
    anonRestrictedUntil:
      account.accountStatus === "ANON_RESTRICTED"
        ? new Date(now.getTime() + ANON_RESTRICTION_DAYS * DAY_MS)
        : null,
  };
}

async function seedDemoAccounts(
  tx: Tx,
  universityIds: ReadonlyMap<string, string>,
  now: Date,
  accounts: readonly DemoAccount[],
  userIds: Map<string, string> = new Map(),
): Promise<Map<string, string>> {
  // Người xác minh (Admin) phải có trước tài khoản trỏ tới họ.
  const ordered = [...accounts].sort(
    (a, b) => Number(a.verifiedByKey !== undefined) - Number(b.verifiedByKey !== undefined),
  );

  for (const account of ordered) {
    const fields = demoUserFields(account, universityIds, userIds, now);
    const user = await tx.user.upsert({
      where: {
        authProvider_providerSubject: {
          authProvider: "GOOGLE",
          providerSubject: account.providerSubject,
        },
      },
      // verified_at chỉ đặt khi tạo, để seed lại không đổi mốc xác minh của tài khoản đã có.
      update:
        account.verificationStatus === "UNVERIFIED" ? { ...fields, verifiedAt: null } : fields,
      create: {
        authProvider: "GOOGLE",
        providerSubject: account.providerSubject,
        verifiedAt: account.verificationStatus === "UNVERIFIED" ? null : now,
        ...fields,
      },
    });
    userIds.set(account.key, user.id);

    const consentKey = {
      userId: user.id,
      purpose: "CORE_PROCESSING",
      policyVersion: DEMO_CONSENT_POLICY_VERSION,
    };
    await tx.consentRecord.upsert({
      where: { userId_purpose_policyVersion: consentKey },
      update: {},
      create: { ...consentKey, grantedAt: now },
    });
  }
  return userIds;
}

/** Seed danh mục ĐHĐN, (tùy chọn) tài khoản mẫu và cuộc thi mẫu trong một transaction. */
export async function seedDatabase(
  prisma: PrismaClient,
  options: SeedOptions,
  data: ReferenceData = REFERENCE_DATA,
): Promise<SeedSummary> {
  const now = options.now ?? new Date();
  const includeDemoCompetitions = options.includeDemoCompetitions === true;
  if (includeDemoCompetitions && !options.includeDemoAccounts) {
    throw new Error("Seed: cuộc thi mẫu cần tài khoản mẫu; bật includeDemoAccounts.");
  }
  const demoAccounts = includeDemoCompetitions
    ? [...DEMO_ACCOUNTS, ...DEMO_COMPETITION_ACCOUNTS]
    : DEMO_ACCOUNTS;

  let demoCompetitions = 0;
  await prisma.$transaction(
    async (tx) => {
      const universityIds = await seedUniversities(tx, data);
      await seedEmailDomains(tx, data, universityIds);
      if (!options.includeDemoAccounts) return;
      const userIds = await seedDemoAccounts(tx, universityIds, now, demoAccounts);
      if (!includeDemoCompetitions) return;
      demoCompetitions = await seedDemoCompetitions(tx, {
        now,
        universityIds,
        userIds,
        accounts: new Map(demoAccounts.map((account) => [account.key, account])),
      });
    },
    { timeout: includeDemoCompetitions ? 120_000 : 30_000 },
  );

  return {
    universities: data.universities.length,
    emailDomains: data.emailDomains.length,
    demoAccounts: options.includeDemoAccounts ? demoAccounts.length : 0,
    demoCompetitions,
  };
}
