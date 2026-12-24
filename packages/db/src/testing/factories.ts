// Fixture và test factory dùng chung cho kiểm thử tích hợp/đơn vị (T-017).
// Export qua `@ud-nexus/db/testing/factories`; dùng chung vòng đời schema tạm từ `./database`
// với `@ud-nexus/db/testing` (`createTestDatabase`).
// Mọi factory chỉ nhận `FactoryDbClient` (tương thích cả PrismaClient lẫn Prisma.TransactionClient),
// sinh giá trị mặc định hợp lệ với các ràng buộc CHECK/UNIQUE/FK và hỗ trợ overrides an toàn kiểu.
import { createHash, randomBytes } from "node:crypto";

import type { Prisma, PrismaClient } from "../generated/prisma/client";

export {
  assertNotProduction,
  createIsolatedTestDatabase,
  quoteSqlIdentifier,
  validateTestSchemaPrefix,
  type IsolatedTestDatabase,
} from "./database";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const NAMESPACE_PATTERN = /^[a-z0-9]{1,10}$/i;

export type FactoryDbClient = Pick<
  PrismaClient,
  | "university"
  | "emailDomain"
  | "user"
  | "authSession"
  | "consentRecord"
  | "organizerUnit"
  | "competition"
  | "dropSession"
  | "dropRegistration"
>;

export interface TestSequence {
  readonly namespace: string;
  next(): number;
}

/**
 * Tạo bộ đếm tăng dần kèm namespace để giảm tối đa nguy cơ trùng khóa UNIQUE khi dùng giá trị mặc định.
 * - Mặc định sinh 8 ký tự hex ngẫu nhiên (32-bit entropy), vừa giới hạn VARCHAR(20) của `universities.code`
 *   và `consent_records.policy_version`.
 * - Nếu tự truyền `namespace`: phải gồm 1–10 ký tự chữ/số (`a-z0-9`, chuẩn hóa về chữ thường) và người gọi
 *   tự bảo đảm các instance trong cùng schema không dùng chung namespace.
 * - Không bảo đảm tính duy nhất tuyệt đối nếu người gọi truyền `overrides` trùng nhau hoặc tái sử dụng namespace.
 */
export function createTestSequence(namespace?: string): TestSequence {
  if (namespace !== undefined && !NAMESPACE_PATTERN.test(namespace)) {
    throw new Error(
      `namespace không hợp lệ: "${namespace}" (chỉ gồm 1–10 ký tự chữ/số a-z, 0-9, không chứa dấu hay khoảng trắng).`,
    );
  }
  const ns = (namespace ?? randomBytes(4).toString("hex")).toLowerCase();
  let counter = 0;
  return {
    namespace: ns,
    next: () => {
      counter += 1;
      return counter;
    },
  };
}

const defaultSequence = createTestSequence();

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

export type UniversityFactoryInput = Partial<Prisma.UniversityUncheckedCreateInput>;
export type EmailDomainFactoryInput = Partial<Prisma.EmailDomainUncheckedCreateInput>;
export type UserFactoryInput = Partial<Prisma.UserUncheckedCreateInput>;
export type AuthSessionFactoryInput = Partial<Prisma.AuthSessionUncheckedCreateInput>;
export type ConsentRecordFactoryInput = Partial<Prisma.ConsentRecordUncheckedCreateInput>;
export type OrganizerUnitFactoryInput = Partial<Prisma.OrganizerUnitUncheckedCreateInput>;
export type CompetitionFactoryInput = Partial<Prisma.CompetitionUncheckedCreateInput>;
export type DropSessionFactoryInput = Partial<Prisma.DropSessionUncheckedCreateInput>;
export type DropRegistrationFactoryInput = Partial<Prisma.DropRegistrationUncheckedCreateInput>;

export function buildUniversityInput(
  overrides: UniversityFactoryInput = {},
  seq: TestSequence = defaultSequence,
): Prisma.UniversityUncheckedCreateInput {
  const n = seq.next();
  return {
    // Tối đa 20 ký tự (1 + 8 + 1 + chữ số), viết hoa để khớp CHECK universities_code_uppercase.
    code: `U${seq.namespace.toUpperCase()}_${n}`,
    name: `Trường thử nghiệm ${n}`,
    isActive: true,
    ...overrides,
  };
}

export function buildEmailDomainInput(
  universityId: string,
  overrides: EmailDomainFactoryInput = {},
  seq: TestSequence = defaultSequence,
): Prisma.EmailDomainUncheckedCreateInput {
  const n = seq.next();
  return {
    universityId,
    // Chữ thường hoàn toàn để khớp CHECK email_domains_domain_lowercase và ux_email_domains_domain.
    domain: `d${n}.${seq.namespace}.udn.test`,
    accountType: "STUDENT",
    provider: "GOOGLE",
    isActive: true,
    ...overrides,
  };
}

export function buildUserInput(
  overrides: UserFactoryInput = {},
  seq: TestSequence = defaultSequence,
): Prisma.UserUncheckedCreateInput {
  const n = seq.next();
  return {
    email: `user.${seq.namespace}.${n}@udn.test`,
    fullName: `Người dùng thử ${n}`,
    authProvider: "GOOGLE",
    providerSubject: `test:${seq.namespace}:${n}`,
    systemRole: "STUDENT",
    // Mặc định UNVERIFIED để nhất quán QT1 khi chưa gắn schoolEmail/universityId/verifiedAt.
    verificationStatus: "UNVERIFIED",
    accountStatus: "ACTIVE",
    ...overrides,
  };
}

export function buildAuthSessionInput(
  userId: string,
  overrides: AuthSessionFactoryInput = {},
  seq: TestSequence = defaultSequence,
): Prisma.AuthSessionUncheckedCreateInput {
  const n = seq.next();
  const lastSeenAt = overrides.lastSeenAt ? toDate(overrides.lastSeenAt) : new Date();
  const expiresAt = overrides.expiresAt
    ? toDate(overrides.expiresAt)
    : new Date(lastSeenAt.getTime() + 30 * MINUTE_MS);
  // Bảo đảm absolute_expires_at >= expires_at trừ khi người gọi cố tình override.
  const absoluteExpiresAt = overrides.absoluteExpiresAt
    ? toDate(overrides.absoluteExpiresAt)
    : new Date(expiresAt.getTime() + 12 * HOUR_MS);

  return {
    userId,
    tokenHash: sha256Hex(`session-token:${seq.namespace}:${n}`),
    csrfSecretHash: sha256Hex(`csrf-secret:${seq.namespace}:${n}`),
    lastSeenAt,
    expiresAt,
    absoluteExpiresAt,
    ...overrides,
  };
}

export function buildConsentRecordInput(
  userId: string,
  overrides: ConsentRecordFactoryInput = {},
  seq: TestSequence = defaultSequence,
): Prisma.ConsentRecordUncheckedCreateInput {
  const n = seq.next();
  return {
    userId,
    purpose: "CORE_PROCESSING",
    // Kèm namespace (3 + 8 + 1 + chữ số <= 20 ký tự VARCHAR(20)) để 2 instance mới không trùng nhau trên cùng userId/purpose.
    policyVersion: `v1.${seq.namespace}.${n}`,
    grantedAt: new Date(),
    ...overrides,
  };
}

export function buildOrganizerUnitInput(
  universityId: string,
  contactUserId: string,
  overrides: OrganizerUnitFactoryInput = {},
  seq: TestSequence = defaultSequence,
): Prisma.OrganizerUnitUncheckedCreateInput {
  const n = seq.next();
  return {
    universityId,
    name: `Đơn vị tổ chức ${seq.namespace}-${n}`,
    unitType: "CLUB",
    contactUserId,
    status: "APPROVED",
    contactName: `Liên hệ BTC ${n}`,
    contactEmail: `btc.${seq.namespace}.${n}@udn.test`,
    ...overrides,
  };
}

export function buildCompetitionInput(
  organizerUnitId: string,
  createdById: string,
  overrides: CompetitionFactoryInput = {},
  seq: TestSequence = defaultSequence,
): Prisma.CompetitionUncheckedCreateInput {
  const n = seq.next();
  return {
    organizerUnitId,
    createdById,
    slug: `cuoc-thi-${seq.namespace}-${n}`,
    title: `Cuộc thi thử nghiệm ${n}`,
    template: "HACKATHON_48H",
    status: "DRAFT",
    registrationDeadline: new Date(Date.now() + 7 * 24 * HOUR_MS),
    minTeamSize: 2,
    maxTeamSize: 5,
    minUniversities: 2,
    ...overrides,
  };
}

export function buildDropSessionInput(
  competitionId: string,
  overrides: DropSessionFactoryInput = {},
  seq: TestSequence = defaultSequence,
): Prisma.DropSessionUncheckedCreateInput {
  const n = seq.next();
  return {
    competitionId,
    startsAt: new Date(Date.now() + n * HOUR_MS),
    batch: 0,
    status: "SCHEDULED",
    isTrial: false,
    promptSnapshot: `Đề bài phiên ghép đội thử nghiệm ${n}`,
    ...overrides,
  };
}

export function buildDropRegistrationInput(
  sessionId: string,
  userId: string,
  universityId: string,
  overrides: DropRegistrationFactoryInput = {},
  seq: TestSequence = defaultSequence,
): Prisma.DropRegistrationUncheckedCreateInput {
  const n = seq.next();
  return {
    sessionId,
    userId,
    universityId,
    kind: "INDIVIDUAL",
    statement: `Tôi muốn tìm đồng đội có kinh nghiệm triển khai sản phẩm cho thử thách số ${n}.`,
    primaryAxis: "TECH_DATA",
    filterStatus: "ACCEPTED",
    rejectReason: [],
    ...overrides,
  };
}

export async function createUniversity(
  db: FactoryDbClient,
  overrides: UniversityFactoryInput = {},
  seq: TestSequence = defaultSequence,
) {
  return db.university.create({ data: buildUniversityInput(overrides, seq) });
}

export async function createEmailDomain(
  db: FactoryDbClient,
  overrides: EmailDomainFactoryInput = {},
  seq: TestSequence = defaultSequence,
) {
  const universityId = overrides.universityId ?? (await createUniversity(db, {}, seq)).id;
  return db.emailDomain.create({ data: buildEmailDomainInput(universityId, overrides, seq) });
}

export async function createUser(
  db: FactoryDbClient,
  overrides: UserFactoryInput = {},
  seq: TestSequence = defaultSequence,
) {
  return db.user.create({ data: buildUserInput(overrides, seq) });
}

export async function createAuthSession(
  db: FactoryDbClient,
  overrides: AuthSessionFactoryInput = {},
  seq: TestSequence = defaultSequence,
) {
  const userId = overrides.userId ?? (await createUser(db, {}, seq)).id;
  return db.authSession.create({ data: buildAuthSessionInput(userId, overrides, seq) });
}

export async function createConsentRecord(
  db: FactoryDbClient,
  overrides: ConsentRecordFactoryInput = {},
  seq: TestSequence = defaultSequence,
) {
  const userId = overrides.userId ?? (await createUser(db, {}, seq)).id;
  return db.consentRecord.create({ data: buildConsentRecordInput(userId, overrides, seq) });
}

export async function createOrganizerUnit(
  db: FactoryDbClient,
  overrides: OrganizerUnitFactoryInput = {},
  seq: TestSequence = defaultSequence,
) {
  const universityId = overrides.universityId ?? (await createUniversity(db, {}, seq)).id;
  const contactUserId = overrides.contactUserId ?? (await createUser(db, {}, seq)).id;
  const unit = await db.organizerUnit.create({
    data: buildOrganizerUnitInput(
      universityId,
      contactUserId,
      { ...overrides, contactUserId },
      seq,
    ),
  });
  return { ...unit, contactUserId };
}

export async function createCompetition(
  db: FactoryDbClient,
  overrides: CompetitionFactoryInput = {},
  seq: TestSequence = defaultSequence,
) {
  const organizerUnitId = overrides.organizerUnitId ?? (await createOrganizerUnit(db, {}, seq)).id;
  const createdById = overrides.createdById ?? (await createUser(db, {}, seq)).id;
  return db.competition.create({
    data: buildCompetitionInput(organizerUnitId, createdById, overrides, seq),
  });
}

export async function createDropSession(
  db: FactoryDbClient,
  overrides: DropSessionFactoryInput = {},
  seq: TestSequence = defaultSequence,
) {
  const competitionId = overrides.competitionId ?? (await createCompetition(db, {}, seq)).id;
  return db.dropSession.create({
    data: buildDropSessionInput(competitionId, overrides, seq),
  });
}

export async function createDropRegistration(
  db: FactoryDbClient,
  overrides: DropRegistrationFactoryInput = {},
  seq: TestSequence = defaultSequence,
) {
  const sessionId = overrides.sessionId ?? (await createDropSession(db, {}, seq)).id;
  const userId = overrides.userId ?? (await createUser(db, {}, seq)).id;
  const universityId = overrides.universityId ?? (await createUniversity(db, {}, seq)).id;
  return db.dropRegistration.create({
    data: buildDropRegistrationInput(sessionId, userId, universityId, overrides, seq),
  });
}

export interface TestFactories {
  readonly sequence: TestSequence;
  readonly university: (overrides?: UniversityFactoryInput) => ReturnType<typeof createUniversity>;
  readonly emailDomain: (
    overrides?: EmailDomainFactoryInput,
  ) => ReturnType<typeof createEmailDomain>;
  readonly user: (overrides?: UserFactoryInput) => ReturnType<typeof createUser>;
  readonly authSession: (
    overrides?: AuthSessionFactoryInput,
  ) => ReturnType<typeof createAuthSession>;
  readonly consentRecord: (
    overrides?: ConsentRecordFactoryInput,
  ) => ReturnType<typeof createConsentRecord>;
  readonly organizerUnit: (
    overrides?: OrganizerUnitFactoryInput,
  ) => ReturnType<typeof createOrganizerUnit>;
  readonly competition: (
    overrides?: CompetitionFactoryInput,
  ) => ReturnType<typeof createCompetition>;
  readonly dropSession: (
    overrides?: DropSessionFactoryInput,
  ) => ReturnType<typeof createDropSession>;
  readonly dropRegistration: (
    overrides?: DropRegistrationFactoryInput,
  ) => ReturnType<typeof createDropRegistration>;
}

/**
 * Tạo tập factory gắn với một kết nối/transaction Prisma và bộ đếm riêng.
 * Khi các migration sau (T-016, T-034, T-054, T-152…) merge vào `develop`, bổ sung thêm
 * builder/creator theo đúng mẫu này.
 */
export function createTestFactories(
  db: FactoryDbClient,
  options: { readonly namespace?: string } = {},
): TestFactories {
  const sequence = createTestSequence(options.namespace);
  return {
    sequence,
    university: (overrides) => createUniversity(db, overrides, sequence),
    emailDomain: (overrides) => createEmailDomain(db, overrides, sequence),
    user: (overrides) => createUser(db, overrides, sequence),
    authSession: (overrides) => createAuthSession(db, overrides, sequence),
    consentRecord: (overrides) => createConsentRecord(db, overrides, sequence),
    organizerUnit: (overrides) => createOrganizerUnit(db, overrides, sequence),
    competition: (overrides) => createCompetition(db, overrides, sequence),
    dropSession: (overrides) => createDropSession(db, overrides, sequence),
    dropRegistration: (overrides) => createDropRegistration(db, overrides, sequence),
  };
}
