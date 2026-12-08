// Danh mục trường và tên miền email ĐHĐN cho seed (T-011).
// Nguồn duy nhất: docs/design/data/email-domains-seed.json (kết quả xác minh DNS MX ở T-005, ADR-15).
// Kiểm tra dữ liệu trước khi ghi để lỗi nhập liệu trong JSON dừng seed với thông báo rõ ràng.
import rawSeed from "../../../../docs/design/data/email-domains-seed.json" with { type: "json" };

export const EMAIL_ACCOUNT_TYPES = ["STUDENT", "STAFF"] as const;
export const AUTH_PROVIDERS = ["GOOGLE", "MICROSOFT"] as const;

export type EmailAccountType = (typeof EMAIL_ACCOUNT_TYPES)[number];
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

export interface UniversitySeed {
  readonly code: string;
  readonly name: string;
  readonly isActive: boolean;
}

export interface EmailDomainSeed {
  readonly universityCode: string;
  readonly domain: string;
  readonly accountType: EmailAccountType;
  readonly provider: AuthProvider;
  readonly isActive: boolean;
}

export interface ReferenceData {
  readonly universities: readonly UniversitySeed[];
  readonly emailDomains: readonly EmailDomainSeed[];
}

/** Dữ liệu seed sai định dạng. Thông báo chỉ ra mục lỗi và cách sửa trong tệp JSON. */
export class SeedDataError extends Error {
  constructor(message: string) {
    super(`${message} Sửa docs/design/data/email-domains-seed.json rồi chạy lại seed.`);
    this.name = "SeedDataError";
  }
}

type RawRecord = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is RawRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readArray(input: RawRecord, key: string): readonly RawRecord[] {
  const value = input[key];
  if (!Array.isArray(value) || !value.every(isRecord)) {
    throw new SeedDataError(`Thiếu mảng "${key}" gồm các object.`);
  }
  return value;
}

function readString(item: RawRecord, key: string, where: string): string {
  const value = item[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new SeedDataError(`${where}: "${key}" phải là chuỗi không rỗng.`);
  }
  return value;
}

function readBoolean(item: RawRecord, key: string, where: string): boolean {
  const value = item[key];
  if (typeof value !== "boolean") {
    throw new SeedDataError(`${where}: "${key}" phải là true hoặc false.`);
  }
  return value;
}

function readOneOf<T extends string>(
  item: RawRecord,
  key: string,
  allowed: readonly T[],
  where: string,
): T {
  const value = readString(item, key, where);
  const match = allowed.find((option) => option === value);
  if (match === undefined) {
    throw new SeedDataError(`${where}: "${key}" = "${value}" không thuộc ${allowed.join(", ")}.`);
  }
  return match;
}

function assertUnique(values: readonly string[], label: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) throw new SeedDataError(`${label} "${value}" bị trùng.`);
    seen.add(value);
  }
}

function parseUniversity(item: RawRecord, index: number): UniversitySeed {
  const where = `universities[${index}]`;
  const code = readString(item, "code", where);
  if (code !== code.toUpperCase()) {
    throw new SeedDataError(`${where}: mã trường "${code}" phải viết hoa.`);
  }
  return {
    code,
    name: readString(item, "name", where),
    isActive: readBoolean(item, "is_active", where),
  };
}

function parseEmailDomain(
  item: RawRecord,
  index: number,
  universityCodes: ReadonlySet<string>,
): EmailDomainSeed {
  const where = `email_domains[${index}]`;
  const universityCode = readString(item, "university_code", where);
  if (!universityCodes.has(universityCode)) {
    throw new SeedDataError(`${where}: mã trường "${universityCode}" không có trong universities.`);
  }
  const domain = readString(item, "domain", where);
  if (domain !== domain.toLowerCase()) {
    throw new SeedDataError(`${where}: tên miền "${domain}" phải viết chữ thường.`);
  }
  return {
    universityCode,
    domain,
    accountType: readOneOf(item, "account_type", EMAIL_ACCOUNT_TYPES, where),
    provider: readOneOf(item, "provider", AUTH_PROVIDERS, where),
    isActive: readBoolean(item, "is_active", where),
  };
}

/** Kiểm tra và chuyển dữ liệu JSON (snake_case) sang dạng dùng cho seed. */
export function parseReferenceData(input: unknown): ReferenceData {
  if (!isRecord(input)) throw new SeedDataError("Tệp seed phải là một object JSON.");

  const universities = readArray(input, "universities").map(parseUniversity);
  assertUnique(
    universities.map((u) => u.code),
    "Mã trường",
  );

  const codes = new Set(universities.map((u) => u.code));
  const emailDomains = readArray(input, "email_domains").map((item, index) =>
    parseEmailDomain(item, index, codes),
  );
  assertUnique(
    emailDomains.map((d) => d.domain),
    "Tên miền",
  );

  return { universities, emailDomains };
}

export const REFERENCE_DATA: ReferenceData = parseReferenceData(rawSeed);
