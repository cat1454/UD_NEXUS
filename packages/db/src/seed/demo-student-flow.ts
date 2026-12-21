// Bộ dữ liệu mẫu tương tác cho luồng nghiệp vụ sinh viên (local & staging).
// Tách biệt hoàn toàn khỏi `seedDatabase` (`db:seed`) để không ảnh hưởng CI hay schema.integration.test.ts.
// - Không đụng chạm tài khoản Google thật (chỉ tra cứu theo email khi truyền DEMO_*_EMAIL).
// - Nhân vật nền (BTC, Giám khảo, thí sinh đội khác) dùng `providerSubject = "demo-npc:<key>"` và
//   email `@example.com` (RFC 2606), không trùng email thật và không đăng nhập được từ Internet.
import { type PrismaClient } from "../generated/prisma/client";
import { seedDatabase } from "./seed";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MIN_MS = 60 * 1000;

/** Khớp CONSENT_POLICY_VERSION trong packages/core/src/auth/consent.ts. */
export const DEMO_CONSENT_CURRENT_VERSION = "2026.12";

/** Mã mời đội chuẩn Crockford Base32 (^[0-9A-HJKMNP-TV-Z]{6}$ — không dùng I, L, O, U). */
export const DEMO_INVITE_CODES = {
  teamA: "BK269H",
  teamB: "DN26A8",
  teamBkshark: "BK27SH",
} as const;

export const DEMO_COMPETITION_SLUGS = {
  bkshark2027: "demo-bkshark-2027",
  startup: "demo-udn-startup-2026",
  hackathon: "demo-smart-danang-hackathon-2026",
  digitalImpact: "demo-udn-digital-impact-2026",
} as const;

/** Liên kết công khai thuộc whitelist QT8 (github.com) để Preflight/Kiểm tra liên kết trả PUBLIC_OK. */
export const DEFAULT_DEMO_SLIDE_URL = "https://github.com/nodejs/node";
export const DEFAULT_DEMO_REPO_URL = "https://github.com/microsoft/TypeScript";

const ALLOWED_LINK_HOSTS: ReadonlySet<string> = new Set([
  "drive.google.com",
  "docs.google.com",
  "figma.com",
  "www.figma.com",
  "github.com",
  "www.github.com",
]);

const NPC_SUBJECT_PREFIX = "demo-npc:";
const SEED_SUBJECT_PREFIX = "seed:";
const PRODUCTION_HOST_FRAGMENT = "nexus.udn.vn";

/** UUIDv7 cố định để seed chạy lặp lại an toàn (idempotent) và --reset xóa đúng phần demo. */
const DEMO_IDS = {
  orgUnits: {
    dueClub: "019b1000-0000-7000-8000-000000000101",
    dutUnion: "019b1000-0000-7000-8000-000000000102",
  },
  competitions: {
    bkshark2027: "019b1000-0000-7000-8000-000000000200",
    startup: "019b1000-0000-7000-8000-000000000201",
    hackathon: "019b1000-0000-7000-8000-000000000202",
    digitalImpact: "019b1000-0000-7000-8000-000000000203",
  },
  rounds: {
    bksharkR1: "019b1000-0000-7000-8000-000000000300",
    startupR1: "019b1000-0000-7000-8000-000000000301",
    startupR2: "019b1000-0000-7000-8000-000000000302",
    startupR3: "019b1000-0000-7000-8000-000000000303",
    hackathonR1: "019b1000-0000-7000-8000-000000000304",
    digitalFinal: "019b1000-0000-7000-8000-000000000305",
    bksharkR2: "019b1000-0000-7000-8000-000000000306",
    bksharkR3: "019b1000-0000-7000-8000-000000000307",
  },
  rubric: {
    startup1: "019b1000-0000-7000-8000-000000000401",
    startup2: "019b1000-0000-7000-8000-000000000402",
    startup3: "019b1000-0000-7000-8000-000000000403",
    startup4: "019b1000-0000-7000-8000-000000000404",
    hack1: "019b1000-0000-7000-8000-000000000405",
    hack2: "019b1000-0000-7000-8000-000000000406",
    hack3: "019b1000-0000-7000-8000-000000000407",
    digital1: "019b1000-0000-7000-8000-000000000408",
    digital2: "019b1000-0000-7000-8000-000000000409",
    digital3: "019b1000-0000-7000-8000-000000000410",
    digital4: "019b1000-0000-7000-8000-000000000411",
    bkshark1: "019b1000-0000-7000-8000-000000000412",
    bkshark2: "019b1000-0000-7000-8000-000000000413",
    bkshark3: "019b1000-0000-7000-8000-000000000414",
    bkshark4: "019b1000-0000-7000-8000-000000000415",
  },
  teams: {
    teamBkshark: "019b1000-0000-7000-8000-000000000500",
    teamA: "019b1000-0000-7000-8000-000000000501",
    teamB: "019b1000-0000-7000-8000-000000000502",
    teamC: "019b1000-0000-7000-8000-000000000503",
    teamD: "019b1000-0000-7000-8000-000000000504",
  },
  submissions: {
    teamA: "019b1000-0000-7000-8000-000000000601",
    teamC: "019b1000-0000-7000-8000-000000000602",
    teamD: "019b1000-0000-7000-8000-000000000603",
  },
  assignments: {
    teamC: "019b1000-0000-7000-8000-000000000701",
    teamD: "019b1000-0000-7000-8000-000000000702",
  },
  scores: {
    teamC: "019b1000-0000-7000-8000-000000000711",
    teamD: "019b1000-0000-7000-8000-000000000712",
  },
  results: {
    teamC: "019b1000-0000-7000-8000-000000000721",
    teamD: "019b1000-0000-7000-8000-000000000722",
  },
  feedPosts: {
    p1: "019b1000-0000-7000-8000-000000000801",
    p2: "019b1000-0000-7000-8000-000000000802",
    p3: "019b1000-0000-7000-8000-000000000803",
    p4: "019b1000-0000-7000-8000-000000000804",
    p5: "019b1000-0000-7000-8000-000000000805",
  },
  feedComments: {
    c1: "019b1000-0000-7000-8000-000000000811",
    c2: "019b1000-0000-7000-8000-000000000812",
    c3: "019b1000-0000-7000-8000-000000000813",
    c4: "019b1000-0000-7000-8000-000000000814",
    c5: "019b1000-0000-7000-8000-000000000815",
    c6: "019b1000-0000-7000-8000-000000000816",
    c7: "019b1000-0000-7000-8000-000000000817",
    c8: "019b1000-0000-7000-8000-000000000818",
  },
  feedConnections: {
    requested: "019b1000-0000-7000-8000-000000000821",
    open: "019b1000-0000-7000-8000-000000000822",
    revealed: "019b1000-0000-7000-8000-000000000823",
  },
  feedMessages: {
    open1: "019b1000-0000-7000-8000-000000000831",
    open2: "019b1000-0000-7000-8000-000000000832",
    open3: "019b1000-0000-7000-8000-000000000833",
    rev1: "019b1000-0000-7000-8000-000000000834",
    rev2: "019b1000-0000-7000-8000-000000000835",
  },
  dropSessions: {
    upcoming: "019b1000-0000-7000-8000-000000000901",
    closedRecent: "019b1000-0000-7000-8000-000000000902",
    closedHistory: "019b1000-0000-7000-8000-000000000903",
    liveTrial: "019b1000-0000-7000-8000-000000000904",
    bksharkMorning: [
      "019b1000-0000-7000-8000-000000000961",
      "019b1000-0000-7000-8000-000000000962",
      "019b1000-0000-7000-8000-000000000963",
      "019b1000-0000-7000-8000-000000000964",
      "019b1000-0000-7000-8000-000000000965",
      "019b1000-0000-7000-8000-000000000966",
      "019b1000-0000-7000-8000-000000000967",
      "019b1000-0000-7000-8000-000000000968",
      "019b1000-0000-7000-8000-000000000969",
    ],
    bksharkEvening: [
      "019b1000-0000-7000-8000-000000000971",
      "019b1000-0000-7000-8000-000000000972",
      "019b1000-0000-7000-8000-000000000973",
      "019b1000-0000-7000-8000-000000000974",
      "019b1000-0000-7000-8000-000000000975",
      "019b1000-0000-7000-8000-000000000976",
      "019b1000-0000-7000-8000-000000000977",
      "019b1000-0000-7000-8000-000000000978",
      "019b1000-0000-7000-8000-000000000979",
      "019b1000-0000-7000-8000-00000000097a",
      "019b1000-0000-7000-8000-00000000097b",
      "019b1000-0000-7000-8000-00000000097c",
      "019b1000-0000-7000-8000-00000000097d",
    ],
  },
  dropRooms: {
    closedRecent: "019b1000-0000-7000-8000-000000000911",
    liveTrial: "019b1000-0000-7000-8000-000000000912",
  },
  dropMessages: {
    sys1: "019b1000-0000-7000-8000-000000000921",
    u1: "019b1000-0000-7000-8000-000000000922",
    u2: "019b1000-0000-7000-8000-000000000923",
    u3: "019b1000-0000-7000-8000-000000000924",
    u4: "019b1000-0000-7000-8000-000000000925",
    liveSys: "019b1000-0000-7000-8000-000000000926",
    liveU1: "019b1000-0000-7000-8000-000000000927",
  },
  savedConnections: {
    recent: "019b1000-0000-7000-8000-000000000931",
  },
  savedMessages: {
    m1: "019b1000-0000-7000-8000-000000000941",
    m2: "019b1000-0000-7000-8000-000000000942",
    m3: "019b1000-0000-7000-8000-000000000943",
  },
  takeawayCards: {
    primary: "019b1000-0000-7000-8000-000000000951",
    partner: "019b1000-0000-7000-8000-000000000952",
  },
  pblProjects: {
    p1: "019b1000-0000-7000-8000-000000000a01",
    p2: "019b1000-0000-7000-8000-000000000a02",
  },
  notifications: {
    n1: "019b1000-0000-7000-8000-000000000b01",
    n2: "019b1000-0000-7000-8000-000000000b02",
    n3: "019b1000-0000-7000-8000-000000000b03",
    n4: "019b1000-0000-7000-8000-000000000b04",
  },
} as const;

export class StudentDemoConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StudentDemoConfigError";
  }
}

export const DEMO_VERIFIED_FALLBACK_UNIVERSITIES = [
  "DUE",
  "DUT",
  "VKU",
  "UTE",
  "UED",
  "UFLS",
  "SMP",
  "VNUK",
  "UDCK",
] as const;

export interface VerifiedEmailEntry {
  readonly email: string;
  readonly universityCode?: string;
}

export interface StudentDemoOptions {
  readonly now?: Date;
  readonly primaryEmail?: string;
  readonly partnerEmail?: string;
  readonly extraEmail?: string;
  readonly verifiedEmails?: readonly string[];
  readonly keepUserVerification?: boolean;
  readonly withLiveRoom?: boolean;
  readonly dropDate?: string;
  readonly eveningDropDate?: string;
  readonly slideUrl?: string;
  readonly repoUrl?: string;
}

export interface BksharkDropSlotSummary {
  readonly sessionId: string;
  readonly labelVn: string;
  readonly startsAt: string;
}

export type BksharkMorningSlotSummary = BksharkDropSlotSummary;

export interface ParsedStudentDemoCliOptions extends StudentDemoOptions {
  readonly reset: boolean;
}

export interface StudentDemoBoundActor {
  readonly role: "primary" | "partner" | "extra" | "fourth" | "teamBRecruiter" | "verified";
  readonly userId: string;
  readonly email: string;
  readonly fullName: string;
  readonly universityCode: string;
  readonly source: "REAL_USER" | "SEED_ACCOUNT" | "NPC";
}

export interface StudentDemoSummary {
  readonly mode: "STAGING_BOUND" | "LOCAL_SEED" | "SHARED_NPC";
  readonly actors: readonly StudentDemoBoundActor[];
  readonly verifiedUsers: readonly StudentDemoBoundActor[];
  readonly inviteCodes: typeof DEMO_INVITE_CODES;
  readonly competitionSlugs: typeof DEMO_COMPETITION_SLUGS;
  readonly bksharkEveningSlots: readonly BksharkDropSlotSummary[];
  readonly bksharkMorningSlots: readonly BksharkDropSlotSummary[];
  readonly ids: {
    readonly teamBksharkId: string;
    readonly teamAId: string;
    readonly teamBId: string;
    readonly teamCId: string;
    readonly teamDId: string;
    readonly startupRound1Id: string;
    readonly upcomingDropSessionId: string;
    readonly savedConnectionId: string;
    readonly liveRoomId: string | null;
  };
  readonly paths: readonly string[];
}

function optionalNonEmpty(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim() ?? "";
  return trimmed === "" ? undefined : trimmed;
}

function parseBooleanFlag(raw: string | undefined, name: string): boolean {
  const trimmed = raw?.trim().toLowerCase() ?? "";
  if (trimmed === "" || trimmed === "false") return false;
  if (trimmed === "true") return true;
  throw new StudentDemoConfigError(`${name}="${raw}" không hợp lệ. Đặt true hoặc false.`);
}

function validateAllowedLinkUrl(raw: string, label: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new StudentDemoConfigError(`${label}="${raw}" không phải URL hợp lệ.`);
  }
  if (parsed.protocol !== "https:") {
    throw new StudentDemoConfigError(`${label} phải dùng giao thức https://.`);
  }
  if (!ALLOWED_LINK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new StudentDemoConfigError(
      `${label} dùng tên miền "${parsed.hostname}" ngoài danh sách cho phép (${[...ALLOWED_LINK_HOSTS].join(", ")}).`,
    );
  }
  return raw;
}

const MORNING_SLOT_TIMES: readonly (readonly [number, number])[] = [
  [8, 0],
  [8, 30],
  [9, 0],
  [9, 30],
  [10, 0],
  [10, 30],
  [11, 0],
  [11, 30],
  [12, 0],
];

const EVENING_SLOT_TIMES: readonly (readonly [number, number])[] = [
  [18, 0],
  [18, 30],
  [19, 0],
  [19, 30],
  [20, 0],
  [20, 30],
  [21, 0],
  [21, 30],
  [22, 0],
  [22, 30],
  [23, 0],
  [23, 30],
  [24, 0],
];

function parseDropDateParts(
  dropDate: string,
  envName = "DEMO_DROP_DATE",
): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dropDate);
  if (!match) {
    throw new StudentDemoConfigError(
      `${envName}="${dropDate}" không hợp lệ. Dùng định dạng YYYY-MM-DD (giờ Việt Nam UTC+7).`,
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month ||
    probe.getUTCDate() !== day
  ) {
    throw new StudentDemoConfigError(`${envName}="${dropDate}" không phải ngày có thật.`);
  }
  return { year, month, day };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function buildDropSlotsVn(
  dateParts: { year: number; month: number; day: number },
  times: readonly (readonly [number, number])[],
  ids: readonly string[],
): readonly { readonly id: string; readonly labelVn: string; readonly startsAt: Date }[] {
  const dateLabel = `${dateParts.year}-${pad2(dateParts.month + 1)}-${pad2(dateParts.day)}`;
  return times.map(([hour, minute], index) => ({
    id: ids[index]!,
    labelVn: `${dateLabel} ${pad2(hour)}:${pad2(minute)} (UTC+7)`,
    startsAt: new Date(Date.UTC(dateParts.year, dateParts.month, dateParts.day, hour - 7, minute)),
  }));
}

/** Tính 9 khung giờ phiên ghép đội 08:00–12:00 (mỗi 30 phút, giờ Việt Nam UTC+7, mặc định ngày mai). */
export function resolveMorningDropSlotsVn(
  now: Date,
  dropDate?: string,
): readonly { readonly id: string; readonly labelVn: string; readonly startsAt: Date }[] {
  const dateParts = dropDate
    ? parseDropDateParts(dropDate, "DEMO_DROP_DATE")
    : (() => {
        const vnTomorrow = new Date(now.getTime() + 7 * HOUR_MS + DAY_MS);
        return {
          year: vnTomorrow.getUTCFullYear(),
          month: vnTomorrow.getUTCMonth(),
          day: vnTomorrow.getUTCDate(),
        };
      })();
  return buildDropSlotsVn(dateParts, MORNING_SLOT_TIMES, DEMO_IDS.dropSessions.bksharkMorning);
}

/** Tính 13 khung giờ phiên ghép đội 18:00–24:00 (mỗi 30 phút, giờ Việt Nam UTC+7, mặc định tối nay). */
export function resolveEveningDropSlotsVn(
  now: Date,
  eveningDropDate?: string,
): readonly { readonly id: string; readonly labelVn: string; readonly startsAt: Date }[] {
  const dateParts = eveningDropDate
    ? parseDropDateParts(eveningDropDate, "DEMO_EVENING_DROP_DATE")
    : (() => {
        const vnToday = new Date(now.getTime() + 7 * HOUR_MS);
        return {
          year: vnToday.getUTCFullYear(),
          month: vnToday.getUTCMonth(),
          day: vnToday.getUTCDate(),
        };
      })();
  return buildDropSlotsVn(dateParts, EVENING_SLOT_TIMES, DEMO_IDS.dropSessions.bksharkEvening);
}

/** Phân tích danh sách email cần bật xác minh thủ công & CHAT_HISTORY (vd: "thay@gmail.com, sv2@gmail.com:VKU"). */
export function parseVerifiedEmailEntries(
  rawList: readonly string[],
): readonly VerifiedEmailEntry[] {
  const seen = new Set<string>();
  const entries: VerifiedEmailEntry[] = [];
  for (const rawItem of rawList) {
    const trimmed = rawItem.trim();
    if (trimmed === "") continue;
    const colonIndex = trimmed.indexOf(":");
    const rawEmail = (colonIndex >= 0 ? trimmed.slice(0, colonIndex) : trimmed)
      .trim()
      .toLowerCase();
    const rawCode =
      colonIndex >= 0
        ? trimmed
            .slice(colonIndex + 1)
            .trim()
            .toUpperCase()
        : "";
    if (!rawEmail.includes("@") || rawEmail.startsWith("@") || rawEmail.endsWith("@")) {
      throw new StudentDemoConfigError(
        `DEMO_VERIFIED_EMAILS chứa email không hợp lệ: "${trimmed}". Định dạng: email hoặc email:MÃ_TRƯỜNG (vd: thay@gmail.com:DUE).`,
      );
    }
    if (colonIndex >= 0 && rawCode === "") {
      throw new StudentDemoConfigError(
        `DEMO_VERIFIED_EMAILS thiếu mã trường sau dấu ":" ở mục "${trimmed}".`,
      );
    }
    if (seen.has(rawEmail)) continue;
    seen.add(rawEmail);
    entries.push(rawCode ? { email: rawEmail, universityCode: rawCode } : { email: rawEmail });
  }
  return entries;
}

function parseVerifiedEmailsEnv(raw: string | undefined): readonly string[] | undefined {
  const trimmed = raw?.trim() ?? "";
  if (trimmed === "") return undefined;
  const parts = trimmed
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter((item) => item !== "");
  const normalized = parseVerifiedEmailEntries(parts).map((entry) =>
    entry.universityCode ? `${entry.email}:${entry.universityCode}` : entry.email,
  );
  return normalized.length > 0 ? normalized : undefined;
}

/** Đọc cấu hình seed demo từ env và argv; chặn chạy nhầm lên production hoặc thiếu ALLOW_DEMO_SEED=true. */
export function readStudentDemoOptions(
  env: Readonly<Record<string, string | undefined>>,
  argv: readonly string[] = [],
): ParsedStudentDemoCliOptions {
  const webOrigin = env.WEB_ORIGIN?.trim().toLowerCase() ?? "";
  if (webOrigin.includes(PRODUCTION_HOST_FRAGMENT)) {
    throw new StudentDemoConfigError(
      `Từ chối chạy seed demo trên môi trường production (${env.WEB_ORIGIN}).`,
    );
  }
  if (env.ALLOW_DEMO_SEED?.trim() !== "true") {
    throw new StudentDemoConfigError(
      "Thiếu xác nhận ALLOW_DEMO_SEED=true. Seed demo chỉ chạy khi được bật tường minh trên máy cá nhân hoặc staging.",
    );
  }

  const reset = argv.includes("--reset") || parseBooleanFlag(env.DEMO_RESET, "DEMO_RESET");
  const withLiveRoom =
    argv.includes("--with-live-room") ||
    parseBooleanFlag(env.DEMO_WITH_LIVE_ROOM, "DEMO_WITH_LIVE_ROOM");
  const keepUserVerification = parseBooleanFlag(
    env.DEMO_KEEP_VERIFICATION,
    "DEMO_KEEP_VERIFICATION",
  );

  const primaryEmail = optionalNonEmpty(env.DEMO_PRIMARY_EMAIL)?.toLowerCase();
  const partnerEmail = optionalNonEmpty(env.DEMO_PARTNER_EMAIL)?.toLowerCase();
  const extraEmail = optionalNonEmpty(env.DEMO_EXTRA_EMAIL)?.toLowerCase();
  const verifiedEmails = parseVerifiedEmailsEnv(env.DEMO_VERIFIED_EMAILS);
  const dropDate = optionalNonEmpty(env.DEMO_DROP_DATE);
  if (dropDate) parseDropDateParts(dropDate, "DEMO_DROP_DATE");
  const eveningDropDate = optionalNonEmpty(env.DEMO_EVENING_DROP_DATE);
  if (eveningDropDate) parseDropDateParts(eveningDropDate, "DEMO_EVENING_DROP_DATE");

  const rawSlideUrl = optionalNonEmpty(env.DEMO_SLIDE_URL) ?? DEFAULT_DEMO_SLIDE_URL;
  const rawRepoUrl = optionalNonEmpty(env.DEMO_REPO_URL) ?? DEFAULT_DEMO_REPO_URL;

  return {
    reset,
    withLiveRoom,
    keepUserVerification,
    ...(primaryEmail ? { primaryEmail } : {}),
    ...(partnerEmail ? { partnerEmail } : {}),
    ...(extraEmail ? { extraEmail } : {}),
    ...(verifiedEmails ? { verifiedEmails } : {}),
    ...(dropDate ? { dropDate } : {}),
    ...(eveningDropDate ? { eveningDropDate } : {}),
    slideUrl: validateAllowedLinkUrl(rawSlideUrl, "DEMO_SLIDE_URL"),
    repoUrl: validateAllowedLinkUrl(rawRepoUrl, "DEMO_REPO_URL"),
  };
}

interface ResolvedUser {
  readonly id: string;
  readonly email: string;
  readonly fullName: string;
  readonly universityId: string;
  readonly universityCode: string;
  readonly source: "REAL_USER" | "SEED_ACCOUNT" | "NPC";
}

function npcEmail(key: string): string {
  return `demo.npc.${key}@example.com`;
}

function npcSubject(key: string): string {
  return `${NPC_SUBJECT_PREFIX}${key}`;
}

async function ensureNpcUser(
  prisma: PrismaClient,
  input: {
    readonly key: string;
    readonly fullName: string;
    readonly systemRole: "STUDENT" | "STAFF" | "ADMIN";
    readonly universityCode: string;
    readonly studentCode?: string;
    readonly bio?: string;
    readonly isReadyForTeam?: boolean;
    readonly thinkingAxesPublic?: boolean;
  },
  universityIds: ReadonlyMap<string, string>,
  now: Date,
): Promise<ResolvedUser> {
  const universityId = universityIds.get(input.universityCode);
  if (!universityId) {
    throw new Error(`Demo seed: không tìm thấy mã trường "${input.universityCode}".`);
  }
  const email = npcEmail(input.key);
  const providerSubject = npcSubject(input.key);
  const row = await prisma.user.upsert({
    where: {
      authProvider_providerSubject: { authProvider: "GOOGLE", providerSubject },
    },
    update: {
      email,
      fullName: input.fullName,
      systemRole: input.systemRole,
      universityId,
      studentCode: input.studentCode ?? null,
      verificationStatus: "MANUALLY_VERIFIED",
      accountStatus: "ACTIVE",
      bio: input.bio ?? null,
      isReadyForTeam: input.isReadyForTeam ?? false,
      thinkingAxesPublic: input.thinkingAxesPublic ?? false,
    },
    create: {
      authProvider: "GOOGLE",
      providerSubject,
      email,
      fullName: input.fullName,
      systemRole: input.systemRole,
      universityId,
      studentCode: input.studentCode ?? null,
      verificationStatus: "MANUALLY_VERIFIED",
      verifiedAt: now,
      accountStatus: "ACTIVE",
      bio: input.bio ?? null,
      isReadyForTeam: input.isReadyForTeam ?? false,
      thinkingAxesPublic: input.thinkingAxesPublic ?? false,
    },
    select: { id: true, email: true, fullName: true },
  });
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    universityId,
    universityCode: input.universityCode,
    source: "NPC",
  };
}

async function ensureConsents(prisma: PrismaClient, userId: string, now: Date): Promise<void> {
  for (const purpose of ["CORE_PROCESSING", "CHAT_HISTORY"] as const) {
    const key = {
      userId,
      purpose,
      policyVersion: DEMO_CONSENT_CURRENT_VERSION,
    };
    await prisma.consentRecord.upsert({
      where: { userId_purpose_policyVersion: key },
      update: { withdrawnAt: null },
      create: { ...key, grantedAt: now },
    });
  }
}

async function findSeedAccount(
  prisma: PrismaClient,
  key: string,
  codeByUniversityId: ReadonlyMap<string, string>,
): Promise<ResolvedUser | null> {
  const row = await prisma.user.findUnique({
    where: {
      authProvider_providerSubject: {
        authProvider: "GOOGLE",
        providerSubject: `${SEED_SUBJECT_PREFIX}${key}`,
      },
    },
    select: { id: true, email: true, fullName: true, universityId: true, anonymizedAt: true },
  });
  if (!row || row.anonymizedAt || !row.universityId) return null;
  const universityCode = codeByUniversityId.get(row.universityId);
  if (!universityCode) return null;
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    universityId: row.universityId,
    universityCode,
    source: "SEED_ACCOUNT",
  };
}

async function bindRealUserByEmail(
  prisma: PrismaClient,
  email: string,
  fallbackUniversityCode: string,
  keepUserVerification: boolean,
  universityIds: ReadonlyMap<string, string>,
  codeByUniversityId: ReadonlyMap<string, string>,
  adminId: string,
  now: Date,
): Promise<ResolvedUser> {
  const normalized = email.trim().toLowerCase();
  const matches = await prisma.$queryRaw<
    {
      id: string;
      email: string;
      full_name: string;
      university_id: string | null;
      verification_status: string;
      anonymized_at: Date | null;
    }[]
  >`
    SELECT id, email, full_name, university_id, verification_status, anonymized_at
    FROM users
    WHERE (LOWER(email) = ${normalized} OR LOWER(COALESCE(school_email, '')) = ${normalized})
      AND anonymized_at IS NULL
    ORDER BY created_at ASC
    LIMIT 1
  `;
  const user = matches[0];
  if (!user) {
    throw new StudentDemoConfigError(
      `Không tìm thấy tài khoản "${normalized}" trong CSDL. Hãy đăng nhập Google một lần trên ứng dụng trước khi chạy seed demo.`,
    );
  }

  let universityId = user.university_id;
  if (!keepUserVerification && user.verification_status === "UNVERIFIED") {
    const resolvedUniversityId = universityId ?? universityIds.get(fallbackUniversityCode);
    if (!resolvedUniversityId) {
      throw new Error(`Demo seed: không tìm thấy mã trường "${fallbackUniversityCode}".`);
    }
    await prisma.user.update({
      where: { id: user.id },
      data: {
        universityId: resolvedUniversityId,
        verificationStatus: "MANUALLY_VERIFIED",
        verifiedById: adminId,
        verifiedAt: now,
      },
    });
    universityId = resolvedUniversityId;
  } else if (universityId === null) {
    const fallbackId = universityIds.get(fallbackUniversityCode);
    if (!fallbackId) {
      throw new Error(`Demo seed: không tìm thấy mã trường "${fallbackUniversityCode}".`);
    }
    universityId = fallbackId;
  }

  const universityCode = codeByUniversityId.get(universityId) ?? fallbackUniversityCode;
  await ensureConsents(prisma, user.id, now);

  return {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    universityId,
    universityCode,
    source: "REAL_USER",
  };
}

async function ensureActiveTeamMember(
  prisma: PrismaClient,
  input: {
    readonly teamId: string;
    readonly competitionId: string;
    readonly userId: string;
    readonly universityId: string;
    readonly role: "LEADER" | "MEMBER";
    readonly joinedAt: Date;
  },
): Promise<void> {
  const existingInComp = await prisma.teamMember.findFirst({
    where: { competitionId: input.competitionId, userId: input.userId, leftAt: null },
    select: { id: true, teamId: true, role: true },
  });
  if (existingInComp) {
    if (existingInComp.teamId === input.teamId) {
      await prisma.teamMember.update({
        where: { id: existingInComp.id },
        data: { joinedAt: input.joinedAt, universityId: input.universityId },
      });
    }
    return;
  }

  if (input.role === "LEADER") {
    const existingLeader = await prisma.teamMember.findFirst({
      where: { teamId: input.teamId, role: "LEADER", leftAt: null },
      select: { id: true },
    });
    if (existingLeader) return;
  }

  await prisma.teamMember.create({
    data: {
      teamId: input.teamId,
      competitionId: input.competitionId,
      userId: input.userId,
      universityId: input.universityId,
      role: input.role,
      joinedAt: input.joinedAt,
    },
  });
}

async function upsertFeedAlias(
  prisma: PrismaClient,
  postId: string,
  userId: string,
  alias: string,
): Promise<void> {
  await prisma.feedAlias.upsert({
    where: { postId_userId: { postId, userId } },
    update: { alias },
    create: { postId, userId, alias },
  });
}

/** Xóa riêng dữ liệu demo (và tài khoản NPC `demo-npc:*`), giữ nguyên người dùng thật và `seed:*`. */
export async function resetStudentDemoScenario(prisma: PrismaClient): Promise<void> {
  const demoCompIdSet = new Set<string>(Object.values(DEMO_IDS.competitions));
  const extraComps = await prisma.competition.findMany({
    where: { slug: { in: Object.values(DEMO_COMPETITION_SLUGS) } },
    select: { id: true },
  });
  for (const row of extraComps) demoCompIdSet.add(row.id);
  const compIds = [...demoCompIdSet];

  const orgUnitIds = [...Object.values(DEMO_IDS.orgUnits)];
  const feedPostIds = [...Object.values(DEMO_IDS.feedPosts)];
  const fixedDropSessionIds = [
    DEMO_IDS.dropSessions.upcoming,
    DEMO_IDS.dropSessions.closedRecent,
    DEMO_IDS.dropSessions.closedHistory,
    DEMO_IDS.dropSessions.liveTrial,
    ...DEMO_IDS.dropSessions.bksharkEvening,
    ...DEMO_IDS.dropSessions.bksharkMorning,
  ];

  const dropSessions = await prisma.dropSession.findMany({
    where: { OR: [{ id: { in: fixedDropSessionIds } }, { competitionId: { in: compIds } }] },
    select: { id: true },
  });
  const dropSessionIds = dropSessions.map((s) => s.id);

  const dropRooms = await prisma.dropRoom.findMany({
    where: {
      OR: [
        { id: { in: Object.values(DEMO_IDS.dropRooms) } },
        { sessionId: { in: dropSessionIds } },
      ],
    },
    select: { id: true },
  });
  const dropRoomIds = dropRooms.map((r) => r.id);

  const savedConnections = await prisma.savedConnection.findMany({
    where: {
      OR: [
        { id: { in: Object.values(DEMO_IDS.savedConnections) } },
        { roomId: { in: dropRoomIds } },
      ],
    },
    select: { id: true },
  });
  const savedConnectionIds = savedConnections.map((c) => c.id);

  const teams = await prisma.team.findMany({
    where: {
      OR: [{ id: { in: Object.values(DEMO_IDS.teams) } }, { competitionId: { in: compIds } }],
    },
    select: { id: true },
  });
  const teamIds = teams.map((t) => t.id);

  const rounds = await prisma.round.findMany({
    where: {
      OR: [{ id: { in: Object.values(DEMO_IDS.rounds) } }, { competitionId: { in: compIds } }],
    },
    select: { id: true },
  });
  const roundIds = rounds.map((r) => r.id);

  const submissions = await prisma.submission.findMany({
    where: {
      OR: [
        { id: { in: Object.values(DEMO_IDS.submissions) } },
        { teamId: { in: teamIds } },
        { roundId: { in: roundIds } },
      ],
    },
    select: { id: true },
  });
  const submissionIds = submissions.map((s) => s.id);

  const assignments = await prisma.judgeAssignment.findMany({
    where: {
      OR: [
        { id: { in: Object.values(DEMO_IDS.assignments) } },
        { competitionId: { in: compIds } },
        { submissionId: { in: submissionIds } },
      ],
    },
    select: { id: true },
  });
  const assignmentIds = assignments.map((a) => a.id);

  const scores = await prisma.score.findMany({
    where: {
      OR: [
        { id: { in: Object.values(DEMO_IDS.scores) } },
        { assignmentId: { in: assignmentIds } },
        { submissionId: { in: submissionIds } },
      ],
    },
    select: { id: true },
  });
  const scoreIds = scores.map((s) => s.id);

  const feedConnections = await prisma.feedConnection.findMany({
    where: {
      OR: [
        { id: { in: Object.values(DEMO_IDS.feedConnections) } },
        { postId: { in: feedPostIds } },
      ],
    },
    select: { id: true },
  });
  const feedConnectionIds = feedConnections.map((c) => c.id);

  const npcUsers = await prisma.user.findMany({
    where: { providerSubject: { startsWith: NPC_SUBJECT_PREFIX } },
    select: { id: true },
  });
  const npcUserIds = npcUsers.map((u) => u.id);

  await prisma.$transaction(
    async (tx) => {
      // 1. Kênh kết nối 7 ngày & thẻ tổng kết (lá của Drop).
      if (savedConnectionIds.length > 0) {
        await tx.savedConnectionRead.deleteMany({
          where: { connectionId: { in: savedConnectionIds } },
        });
        await tx.savedConnectionMessage.deleteMany({
          where: { connectionId: { in: savedConnectionIds } },
        });
        await tx.savedConnection.deleteMany({ where: { id: { in: savedConnectionIds } } });
      }
      await tx.takeawayCard.deleteMany({
        where: {
          OR: [
            { id: { in: Object.values(DEMO_IDS.takeawayCards) } },
            ...(dropRoomIds.length > 0 ? [{ roomId: { in: dropRoomIds } }] : []),
          ],
        },
      });

      // 2. Phòng & phiên ghép đội (drop_messages RESTRICT tới room và participant).
      if (dropRoomIds.length > 0) {
        await tx.dropRevealChoice.deleteMany({ where: { roomId: { in: dropRoomIds } } });
        await tx.dropMessage.deleteMany({ where: { roomId: { in: dropRoomIds } } });
        await tx.dropParticipant.deleteMany({ where: { roomId: { in: dropRoomIds } } });
      }
      if (dropSessionIds.length > 0) {
        await tx.dropRegistration.deleteMany({ where: { sessionId: { in: dropSessionIds } } });
      }
      if (dropRoomIds.length > 0) {
        await tx.dropRoom.deleteMany({ where: { id: { in: dropRoomIds } } });
      }
      if (dropSessionIds.length > 0) {
        await tx.dropSession.deleteMany({ where: { id: { in: dropSessionIds } } });
      }

      // 3. Bảng tin ý tưởng ẩn danh & kênh kết nối 72 giờ.
      if (feedConnectionIds.length > 0) {
        await tx.feedConnectionRead.deleteMany({
          where: { connectionId: { in: feedConnectionIds } },
        });
        await tx.feedConnectionMessage.deleteMany({
          where: { connectionId: { in: feedConnectionIds } },
        });
        await tx.feedConnection.deleteMany({ where: { id: { in: feedConnectionIds } } });
      }
      if (feedPostIds.length > 0) {
        await tx.feedPostHide.deleteMany({ where: { postId: { in: feedPostIds } } });
        await tx.feedReaction.deleteMany({ where: { postId: { in: feedPostIds } } });
        await tx.feedComment.deleteMany({ where: { postId: { in: feedPostIds } } });
        await tx.feedAlias.deleteMany({ where: { postId: { in: feedPostIds } } });
        await tx.feedPost.deleteMany({ where: { id: { in: feedPostIds } } });
      }

      // 4. Thông báo & đồ án PBL demo.
      await tx.notification.deleteMany({
        where: { id: { in: Object.values(DEMO_IDS.notifications) } },
      });
      await tx.pblProject.deleteMany({
        where: { id: { in: Object.values(DEMO_IDS.pblProjects) } },
      });

      // 5. Kết quả, chấm điểm, phân công, lời mời.
      await tx.competitionResult.deleteMany({
        where: {
          OR: [
            { id: { in: Object.values(DEMO_IDS.results) } },
            ...(compIds.length > 0 ? [{ competitionId: { in: compIds } }] : []),
          ],
        },
      });
      if (scoreIds.length > 0) {
        await tx.scoreItem.deleteMany({ where: { scoreId: { in: scoreIds } } });
        await tx.score.deleteMany({ where: { id: { in: scoreIds } } });
      }
      if (assignmentIds.length > 0) {
        await tx.judgeAssignment.deleteMany({ where: { id: { in: assignmentIds } } });
      }
      if (compIds.length > 0) {
        await tx.judgeConflict.deleteMany({ where: { competitionId: { in: compIds } } });
        await tx.judgeFacultyReview.deleteMany({ where: { competitionId: { in: compIds } } });
      }
      await tx.invitation.deleteMany({
        where: {
          OR: [
            ...(compIds.length > 0 ? [{ competitionId: { in: compIds } }] : []),
            { organizerUnitId: { in: orgUnitIds } },
          ],
        },
      });

      // 6. Bài nộp & đội thi.
      if (submissionIds.length > 0) {
        await tx.submissionFile.deleteMany({ where: { submissionId: { in: submissionIds } } });
        await tx.submissionLink.deleteMany({ where: { submissionId: { in: submissionIds } } });
        await tx.submissionVersion.deleteMany({ where: { submissionId: { in: submissionIds } } });
        await tx.submission.deleteMany({ where: { id: { in: submissionIds } } });
      }
      if (teamIds.length > 0) {
        await tx.teamMember.deleteMany({ where: { teamId: { in: teamIds } } });
        await tx.team.deleteMany({ where: { id: { in: teamIds } } });
      }

      // 7. Vòng thi, tiêu chí chấm, cuộc thi, đơn vị tổ chức.
      if (compIds.length > 0) {
        await tx.rubricCriterion.deleteMany({ where: { competitionId: { in: compIds } } });
        await tx.round.deleteMany({ where: { competitionId: { in: compIds } } });
        await tx.competition.deleteMany({ where: { id: { in: compIds } } });
      }
      await tx.organizerMember.deleteMany({ where: { organizerUnitId: { in: orgUnitIds } } });
      await tx.organizerUnit.deleteMany({ where: { id: { in: orgUnitIds } } });

      // 8. Chỉ xóa consent và user của NPC do chính script demo tạo ra.
      if (npcUserIds.length > 0) {
        await tx.consentRecord.deleteMany({ where: { userId: { in: npcUserIds } } });
        await tx.user.deleteMany({ where: { id: { in: npcUserIds } } });
      }
    },
    { timeout: 60_000 },
  );
}

/** Seed trọn bộ kịch bản demo luồng sinh viên (idempotent). */
export async function seedStudentDemoScenario(
  prisma: PrismaClient,
  options: StudentDemoOptions = {},
): Promise<StudentDemoSummary> {
  const now = options.now ?? new Date();
  const slideUrl = validateAllowedLinkUrl(options.slideUrl ?? DEFAULT_DEMO_SLIDE_URL, "slideUrl");
  const repoUrl = validateAllowedLinkUrl(options.repoUrl ?? DEFAULT_DEMO_REPO_URL, "repoUrl");
  const keepUserVerification = options.keepUserVerification ?? false;
  const withLiveRoom = options.withLiveRoom ?? false;

  // Đảm bảo danh mục 9 trường và tên miền luôn có sẵn (không đụng tới tài khoản mẫu).
  await seedDatabase(prisma, { includeDemoAccounts: false, now });

  const universities = await prisma.university.findMany({
    select: { id: true, code: true },
  });
  const universityIds = new Map(universities.map((u) => [u.code, u.id]));
  const codeByUniversityId = new Map(universities.map((u) => [u.id, u.code]));

  const hasExplicitEmails = Boolean(
    options.primaryEmail || options.partnerEmail || options.extraEmail,
  );
  const seedPrimary = hasExplicitEmails
    ? null
    : await findSeedAccount(prisma, "sv-dut", codeByUniversityId);

  const mode: StudentDemoSummary["mode"] = hasExplicitEmails
    ? "STAGING_BOUND"
    : seedPrimary
      ? "LOCAL_SEED"
      : "SHARED_NPC";

  // Nhân vật hệ thống (Admin, BTC, Giám khảo)
  const admin =
    (mode === "LOCAL_SEED" ? await findSeedAccount(prisma, "admin", codeByUniversityId) : null) ??
    (await ensureNpcUser(
      prisma,
      {
        key: "admin",
        fullName: "Quản trị viên Hệ thống (Demo)",
        systemRole: "ADMIN",
        universityCode: "DUT",
      },
      universityIds,
      now,
    ));
  const btc =
    (mode === "LOCAL_SEED" ? await findSeedAccount(prisma, "btc", codeByUniversityId) : null) ??
    (await ensureNpcUser(
      prisma,
      {
        key: "btc",
        fullName: "Ban tổ chức ĐHĐN (Demo)",
        systemRole: "STAFF",
        universityCode: "DUE",
      },
      universityIds,
      now,
    ));
  const judge =
    (mode === "LOCAL_SEED"
      ? await findSeedAccount(prisma, "giam-khao", codeByUniversityId)
      : null) ??
    (await ensureNpcUser(
      prisma,
      {
        key: "judge",
        fullName: "Giám khảo Hội đồng (Demo)",
        systemRole: "STAFF",
        universityCode: "UTE",
      },
      universityIds,
      now,
    ));

  // Nhân vật sinh viên (ưu tiên email thật trên Staging → seed:* ở Local → NPC ở chế độ dùng chung).
  const primary = options.primaryEmail
    ? await bindRealUserByEmail(
        prisma,
        options.primaryEmail,
        "DUT",
        keepUserVerification,
        universityIds,
        codeByUniversityId,
        admin.id,
        now,
      )
    : (seedPrimary ??
      (await ensureNpcUser(
        prisma,
        {
          key: "sv-primary",
          fullName: "Nguyễn Minh Khôi (Demo DUT)",
          systemRole: "STUDENT",
          universityCode: "DUT",
          studentCode: "DM1022301",
          bio: "Đam mê AI ứng dụng cho đô thị thông minh, đang tìm đồng đội Kinh tế và Thiết kế.",
          isReadyForTeam: true,
          thinkingAxesPublic: true,
        },
        universityIds,
        now,
      )));

  const partner = options.partnerEmail
    ? await bindRealUserByEmail(
        prisma,
        options.partnerEmail,
        "VKU",
        keepUserVerification,
        universityIds,
        codeByUniversityId,
        admin.id,
        now,
      )
    : ((mode === "LOCAL_SEED"
        ? await findSeedAccount(prisma, "sv-vku", codeByUniversityId)
        : null) ??
      (await ensureNpcUser(
        prisma,
        {
          key: "sv-partner",
          fullName: "Trần Thảo Vy (Demo VKU)",
          systemRole: "STUDENT",
          universityCode: primary.universityCode === "VKU" ? "DUE" : "VKU",
          studentCode: "DM23IT002",
          bio: "Quan tâm sản phẩm số, UX và phân tích dữ liệu người dùng.",
          isReadyForTeam: true,
          thinkingAxesPublic: true,
        },
        universityIds,
        now,
      )));

  const extra = options.extraEmail
    ? await bindRealUserByEmail(
        prisma,
        options.extraEmail,
        "UTE",
        keepUserVerification,
        universityIds,
        codeByUniversityId,
        admin.id,
        now,
      )
    : ((mode === "LOCAL_SEED"
        ? await findSeedAccount(prisma, "sv-otp", codeByUniversityId)
        : null) ??
      (await ensureNpcUser(
        prisma,
        {
          key: "sv-extra",
          fullName: "Lê Quốc Anh (Demo UTE)",
          systemRole: "STUDENT",
          universityCode: "UTE",
          studentCode: "DM23KT003",
          bio: "Thế mạnh về thiết kế phần cứng IoT và vận hành thử nghiệm thực địa.",
          isReadyForTeam: true,
        },
        universityIds,
        now,
      )));

  const fourth =
    (mode === "LOCAL_SEED"
      ? await findSeedAccount(prisma, "sv-xac-minh-thu-cong", codeByUniversityId)
      : null) ??
    (await ensureNpcUser(
      prisma,
      {
        key: "sv-fourth",
        fullName: "Phạm Gia Hân (Demo SMP)",
        systemRole: "STUDENT",
        universityCode: "SMP",
        studentCode: "DMSMP2304",
        bio: "Quan tâm ứng dụng chuyển đổi số trong y tế và giáo dục cộng đồng.",
        isReadyForTeam: true,
      },
      universityIds,
      now,
    ));

  // Đội B (RECRUITING, mã DN26A8): trưởng nhóm NPC luôn KHÁC trường của primary
  // để bất kỳ lúc nào primary nhập DN26A8 đều lập tức kích hoạt trạng thái liên trường ELIGIBLE.
  const recruiterUnivCode = primary.universityCode === "VKU" ? "DUT" : "VKU";
  const teamBRecruiter = await ensureNpcUser(
    prisma,
    {
      key: "sv-recruiter",
      fullName:
        recruiterUnivCode === "DUT" ? "Hoàng Gia Bảo (Demo DUT)" : "Võ Khánh Linh (Demo VKU)",
      systemRole: "STUDENT",
      universityCode: recruiterUnivCode,
      studentCode: "DMRECR005",
      bio: "Đang xây dựng giải pháp cảm biến đô thị, cần đồng đội mảng mô hình kinh doanh.",
      isReadyForTeam: true,
    },
    universityIds,
    now,
  );

  // Bảo đảm primary/partner/extra có consent hiện hành 2026.12 (kể cả khi dùng seed:* ở local).
  await ensureConsents(prisma, primary.id, now);
  await ensureConsents(prisma, partner.id, now);
  await ensureConsents(prisma, extra.id, now);
  await ensureConsents(prisma, fourth.id, now);
  await ensureConsents(prisma, teamBRecruiter.id, now);

  // Bật xác minh thủ công + CHAT_HISTORY (2026.12) cho danh sách email Google thật truyền qua verifiedEmails.
  const verifiedEntries = parseVerifiedEmailEntries(options.verifiedEmails ?? []);
  const verifiedUsers: StudentDemoBoundActor[] = [];
  for (const [index, entry] of verifiedEntries.entries()) {
    const chosenCode =
      entry.universityCode ??
      DEMO_VERIFIED_FALLBACK_UNIVERSITIES[index % DEMO_VERIFIED_FALLBACK_UNIVERSITIES.length]!;
    if (!universityIds.has(chosenCode)) {
      throw new StudentDemoConfigError(
        `DEMO_VERIFIED_EMAILS dùng mã trường "${chosenCode}" không có trong danh mục ĐHĐN.`,
      );
    }
    const bound = await bindRealUserByEmail(
      prisma,
      entry.email,
      chosenCode,
      false,
      universityIds,
      codeByUniversityId,
      admin.id,
      now,
    );
    verifiedUsers.push({
      role: "verified",
      userId: bound.id,
      email: bound.email,
      fullName: bound.fullName,
      universityCode: bound.universityCode,
      source: bound.source,
    });
  }

  // Bổ sung hồ sơ năng lực mặc định nếu đang trống (không ghi đè bio người dùng thật đã tự viết).
  const primaryRow = await prisma.user.findUnique({
    where: { id: primary.id },
    select: { bio: true },
  });
  await prisma.user.update({
    where: { id: primary.id },
    data: {
      isReadyForTeam: true,
      thinkingAxesPublic: true,
      ...(primaryRow?.bio
        ? {}
        : {
            bio: "Sinh viên ĐHĐN đang tìm đồng đội liên trường cho các cuộc thi đổi mới sáng tạo 2026.",
          }),
    },
  });

  // ---------------------------------------------------------------------------
  // 1. Đơn vị tổ chức (2 đơn vị APPROVED)
  // ---------------------------------------------------------------------------
  const dueId = universityIds.get("DUE")!;
  const dutId = universityIds.get("DUT")!;

  await prisma.organizerUnit.upsert({
    where: { id: DEMO_IDS.orgUnits.dueClub },
    update: {
      status: "APPROVED",
      reviewedById: admin.id,
      reviewedAt: new Date(now.getTime() - 30 * DAY_MS),
    },
    create: {
      id: DEMO_IDS.orgUnits.dueClub,
      universityId: dueId,
      name: "CLB Khởi nghiệp & ĐMST ĐHĐN (Demo)",
      unitType: "CLUB",
      contactUserId: btc.id,
      contactName: btc.fullName,
      contactEmail: btc.email,
      status: "APPROVED",
      reviewedById: admin.id,
      reviewedAt: new Date(now.getTime() - 30 * DAY_MS),
    },
  });
  await prisma.organizerUnit.upsert({
    where: { id: DEMO_IDS.orgUnits.dutUnion },
    update: {
      status: "APPROVED",
      reviewedById: admin.id,
      reviewedAt: new Date(now.getTime() - 30 * DAY_MS),
    },
    create: {
      id: DEMO_IDS.orgUnits.dutUnion,
      universityId: dutId,
      name: "Đoàn Thanh niên ĐH Bách khoa (Demo)",
      unitType: "YOUTH_UNION",
      contactUserId: btc.id,
      contactName: btc.fullName,
      contactEmail: btc.email,
      status: "APPROVED",
      reviewedById: admin.id,
      reviewedAt: new Date(now.getTime() - 30 * DAY_MS),
    },
  });

  for (const unitId of [DEMO_IDS.orgUnits.dueClub, DEMO_IDS.orgUnits.dutUnion]) {
    await prisma.organizerMember.upsert({
      where: { organizerUnitId_userId: { organizerUnitId: unitId, userId: btc.id } },
      update: { role: "LEAD", revokedAt: null },
      create: {
        organizerUnitId: unitId,
        userId: btc.id,
        role: "LEAD",
        addedById: admin.id,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // 2. Bốn cuộc thi (BKSHARK 2027 là cuộc thi demo chính), vòng thi và tiêu chí chấm điểm
  // ---------------------------------------------------------------------------
  const dropQuestions = [
    "Khó khăn thực tế lớn nhất của người dùng cuối mà bạn đang nhắm tới là gì?",
    "Yếu tố nào khiến giải pháp của bạn khả thi hơn cách làm hiện tại ở Đà Nẵng?",
    "Vai trò còn thiếu nào trong đội sẽ tạo ra khác biệt lớn nhất trong 2 tuần tới?",
  ];
  const bksharkDropPrompt =
    "Đề xuất ý tưởng khởi nghiệp công nghệ hoặc mô hình kinh doanh sáng tạo giải quyết bài toán thực tế tại Đà Nẵng và khu vực miền Trung cho BKSHARK 2027.";
  const bksharkDropQuestions = [
    "Khách hàng mục tiêu nào sẵn sàng trả tiền sớm nhất cho giải pháp của bạn?",
    "Lợi thế công nghệ hoặc vận hành nào giúp đội giữ khoảng cách với đối thủ?",
    "Mảnh ghép vai trò nào bạn muốn tìm ngay trong buổi ghép đội sáng nay?",
  ];

  const bksharkEligibility = [
    "Sinh viên đang theo học tại các trường thành viên thuộc hệ thống Đại học Đà Nẵng.",
    "Đội từ 2–5 thành viên, bắt buộc có ít nhất 2 trường thành viên ĐHĐN khác nhau.",
    "Khuyến khích đội kết hợp các mảng kỹ thuật, mô hình kinh doanh, trải nghiệm người dùng và vận hành.",
    "Mở 9 khung Phiên ghép đội buổi sáng từ 08:00 đến 12:00 (giờ Việt Nam) để sinh viên tự ghép trực tiếp.",
  ].join("\n");
  const bksharkPrizes = [
    "Giải Nhất: 50.000.000đ + Ươm tạo 6 tháng tại Vườn ươm Khởi nghiệp ĐHĐN",
    "Giải Nhì: 25.000.000đ + Cố vấn 1-1 từ mạng lưới cựu sinh viên Bách khoa",
    "Giải Ba: 10.000.000đ + Gói hạ tầng đám mây cho nguyên mẫu",
    "Giải Triển vọng: 5.000.000đ + Giấy chứng nhận của Đoàn Thanh niên ĐH Bách khoa",
  ].join("\n");

  const startupEligibility = [
    "Đội từ 2–5 sinh viên đang theo học tại hệ thống Đại học Đà Nẵng.",
    "Bắt buộc có thành viên đến từ ít nhất 2 trường thành viên ĐHĐN khác nhau.",
    "Ý tưởng giải quyết bài toán thực tế tại Đà Nẵng và chưa đạt giải cấp quốc gia cùng nội dung.",
  ].join("\n");
  const startupPrizes = [
    "Giải Nhất: 30.000.000đ + Hỗ trợ kết nối doanh nghiệp thí điểm",
    "Giải Nhì: 15.000.000đ + Gói cố vấn phát triển sản phẩm",
    "Giải Ba: 8.000.000đ + Giấy chứng nhận thành tích ĐHĐN",
  ].join("\n");

  const hackathonEligibility = [
    "Đội liên trường 2–4 sinh viên, tối thiểu 2 trường thành viên ĐHĐN.",
    "Khuyến khích đội có đủ vai trò lập trình, thiết kế sản phẩm và phân tích nghiệp vụ.",
    "Sản phẩm nộp ở dạng mã nguồn/nguyên mẫu kèm đường dẫn công khai có thể kiểm chứng.",
  ].join("\n");
  const hackathonPrizes = [
    "Giải Nhất: 20.000.000đ + Bộ thiết bị IoT nghiên cứu",
    "Giải Nhì: 10.000.000đ + Tài trợ triển khai thử nghiệm thực địa",
    "Giải Ba: 5.000.000đ + Giấy chứng nhận Hackathon ĐHĐN",
  ].join("\n");

  const digitalEligibility = [
    "Mở cho sinh viên toàn hệ thống Đại học Đà Nẵng.",
    "Đội từ 2–4 thành viên, tối thiểu 2 trường thành viên ĐHĐN.",
    "Hồ sơ dự thi tập trung vào cải tiến học tập, học liệu mở và vận hành giáo dục.",
  ].join("\n");
  const digitalPrizes = [
    "Giải Nhất: 15.000.000đ + Triển khai thử nghiệm trong hệ thống ĐHĐN",
    "Giải Nhì: 8.000.000đ + Giấy chứng nhận thành tích chuyển đổi số",
    "Giải Ba: 4.000.000đ + Khuyến khích nghiên cứu liên trường",
  ].join("\n");

  await prisma.competition.upsert({
    where: { id: DEMO_IDS.competitions.bkshark2027 },
    update: {
      status: "PUBLISHED",
      registrationDeadline: new Date(now.getTime() + 14 * DAY_MS),
      dropPrompt: bksharkDropPrompt,
      dropPromptQuestions: bksharkDropQuestions,
      eligibilitySummary: bksharkEligibility,
      prizeStructure: bksharkPrizes,
      bannerFileKey: null,
      rulesFileKey: null,
    },
    create: {
      id: DEMO_IDS.competitions.bkshark2027,
      organizerUnitId: DEMO_IDS.orgUnits.dutUnion,
      slug: DEMO_COMPETITION_SLUGS.bkshark2027,
      title: "BKSHARK 2027 — Sân chơi Khởi nghiệp & Đổi mới Sáng tạo ĐH Bách khoa",
      template: "STARTUP_3_ROUNDS",
      status: "PUBLISHED",
      field: "Khởi nghiệp & Công nghệ",
      registrationDeadline: new Date(now.getTime() + 14 * DAY_MS),
      minTeamSize: 2,
      maxTeamSize: 5,
      minUniversities: 2,
      bannerFileKey: null,
      rulesFileKey: null,
      dropPrompt: bksharkDropPrompt,
      dropPromptQuestions: bksharkDropQuestions,
      eligibilitySummary: bksharkEligibility,
      prizeStructure: bksharkPrizes,
      createdById: btc.id,
    },
  });

  await prisma.competition.upsert({
    where: { id: DEMO_IDS.competitions.startup },
    update: {
      status: "PUBLISHED",
      registrationDeadline: new Date(now.getTime() + 10 * DAY_MS),
      eligibilitySummary: startupEligibility,
      prizeStructure: startupPrizes,
      bannerFileKey: null,
      rulesFileKey: null,
    },
    create: {
      id: DEMO_IDS.competitions.startup,
      organizerUnitId: DEMO_IDS.orgUnits.dueClub,
      slug: DEMO_COMPETITION_SLUGS.startup,
      title: "UDN Startup & Innovation Challenge 2026",
      template: "STARTUP_3_ROUNDS",
      status: "PUBLISHED",
      field: "Khởi nghiệp & Công nghệ",
      registrationDeadline: new Date(now.getTime() + 10 * DAY_MS),
      minTeamSize: 2,
      maxTeamSize: 5,
      minUniversities: 2,
      bannerFileKey: null,
      rulesFileKey: null,
      dropPrompt:
        "Đề xuất ý tưởng công nghệ hoặc mô hình dịch vụ giải quyết một bài toán thực tế tại Đà Nẵng cho sinh viên hoặc hộ kinh doanh nhỏ.",
      dropPromptQuestions: dropQuestions,
      eligibilitySummary: startupEligibility,
      prizeStructure: startupPrizes,
      createdById: btc.id,
    },
  });

  await prisma.competition.upsert({
    where: { id: DEMO_IDS.competitions.hackathon },
    update: {
      status: "PUBLISHED",
      registrationDeadline: new Date(now.getTime() + 3 * DAY_MS),
      eligibilitySummary: hackathonEligibility,
      prizeStructure: hackathonPrizes,
      bannerFileKey: null,
      rulesFileKey: null,
    },
    create: {
      id: DEMO_IDS.competitions.hackathon,
      organizerUnitId: DEMO_IDS.orgUnits.dutUnion,
      slug: DEMO_COMPETITION_SLUGS.hackathon,
      title: "Smart Da Nang Hackathon 48H",
      template: "HACKATHON_48H",
      status: "PUBLISHED",
      field: "Đô thị thông minh",
      registrationDeadline: new Date(now.getTime() + 3 * DAY_MS),
      minTeamSize: 2,
      maxTeamSize: 4,
      minUniversities: 2,
      bannerFileKey: null,
      rulesFileKey: null,
      dropPrompt:
        "Xây dựng nguyên mẫu số hóa giao thông, cảnh báo ngập lụt hoặc tiết kiệm năng lượng cho khu vực đô thị ven biển Đà Nẵng.",
      dropPromptQuestions: dropQuestions,
      eligibilitySummary: hackathonEligibility,
      prizeStructure: hackathonPrizes,
      createdById: btc.id,
    },
  });

  await prisma.competition.upsert({
    where: { id: DEMO_IDS.competitions.digitalImpact },
    update: {
      status: "RESULTS_PUBLISHED",
      registrationDeadline: new Date(now.getTime() - 25 * DAY_MS),
      eligibilitySummary: digitalEligibility,
      prizeStructure: digitalPrizes,
      bannerFileKey: null,
      rulesFileKey: null,
    },
    create: {
      id: DEMO_IDS.competitions.digitalImpact,
      organizerUnitId: DEMO_IDS.orgUnits.dueClub,
      slug: DEMO_COMPETITION_SLUGS.digitalImpact,
      title: "UDN Digital Impact 2026",
      template: "DIGITAL_TRANSFORMATION",
      status: "RESULTS_PUBLISHED",
      field: "Chuyển đổi số giáo dục",
      registrationDeadline: new Date(now.getTime() - 25 * DAY_MS),
      minTeamSize: 2,
      maxTeamSize: 4,
      minUniversities: 2,
      bannerFileKey: null,
      rulesFileKey: null,
      dropPrompt: "Đề xuất công cụ số cải thiện trải nghiệm học tập và nghiên cứu liên trường.",
      dropPromptQuestions: dropQuestions,
      eligibilitySummary: digitalEligibility,
      prizeStructure: digitalPrizes,
      createdById: btc.id,
    },
  });

  const roundDefs = [
    {
      id: DEMO_IDS.rounds.bksharkR1,
      competitionId: DEMO_IDS.competitions.bkshark2027,
      seq: 1,
      name: "Vòng 1 · Hồ sơ Ý tưởng BKSHARK 2027",
      status: "OPEN",
      opensAt: new Date(now.getTime() - 2 * DAY_MS),
      submissionDeadline: new Date(now.getTime() + 10 * DAY_MS),
      judgingDeadline: new Date(now.getTime() + 13 * DAY_MS),
      closedAt: null,
      resultsPublishedAt: null,
    },
    {
      id: DEMO_IDS.rounds.bksharkR2,
      competitionId: DEMO_IDS.competitions.bkshark2027,
      seq: 2,
      name: "Vòng 2 · Thẩm định & Nguyên mẫu",
      status: "UPCOMING",
      opensAt: new Date(now.getTime() + 11 * DAY_MS),
      submissionDeadline: new Date(now.getTime() + 25 * DAY_MS),
      judgingDeadline: new Date(now.getTime() + 28 * DAY_MS),
      closedAt: null,
      resultsPublishedAt: null,
    },
    {
      id: DEMO_IDS.rounds.bksharkR3,
      competitionId: DEMO_IDS.competitions.bkshark2027,
      seq: 3,
      name: "Vòng 3 · Gọi vốn Chung kết",
      status: "UPCOMING",
      opensAt: new Date(now.getTime() + 27 * DAY_MS),
      submissionDeadline: new Date(now.getTime() + 40 * DAY_MS),
      judgingDeadline: new Date(now.getTime() + 43 * DAY_MS),
      closedAt: null,
      resultsPublishedAt: null,
    },
    {
      id: DEMO_IDS.rounds.startupR1,
      competitionId: DEMO_IDS.competitions.startup,
      seq: 1,
      name: "Vòng 1 · Đề xuất ý tưởng",
      status: "OPEN",
      opensAt: new Date(now.getTime() - 3 * DAY_MS),
      submissionDeadline: new Date(now.getTime() + 5 * DAY_MS),
      judgingDeadline: new Date(now.getTime() + 8 * DAY_MS),
      closedAt: null,
      resultsPublishedAt: null,
    },
    {
      id: DEMO_IDS.rounds.startupR2,
      competitionId: DEMO_IDS.competitions.startup,
      seq: 2,
      name: "Vòng 2 · Nguyên mẫu thử nghiệm",
      status: "UPCOMING",
      opensAt: new Date(now.getTime() + 6 * DAY_MS),
      submissionDeadline: new Date(now.getTime() + 18 * DAY_MS),
      judgingDeadline: new Date(now.getTime() + 21 * DAY_MS),
      closedAt: null,
      resultsPublishedAt: null,
    },
    {
      id: DEMO_IDS.rounds.startupR3,
      competitionId: DEMO_IDS.competitions.startup,
      seq: 3,
      name: "Vòng 3 · Chung kết thuyết trình",
      status: "UPCOMING",
      opensAt: new Date(now.getTime() + 20 * DAY_MS),
      submissionDeadline: new Date(now.getTime() + 30 * DAY_MS),
      judgingDeadline: new Date(now.getTime() + 33 * DAY_MS),
      closedAt: null,
      resultsPublishedAt: null,
    },
    {
      id: DEMO_IDS.rounds.hackathonR1,
      competitionId: DEMO_IDS.competitions.hackathon,
      seq: 1,
      name: "Vòng Hackathon 48 giờ",
      status: "OPEN",
      opensAt: new Date(now.getTime() - 1 * DAY_MS),
      submissionDeadline: new Date(now.getTime() + 2 * DAY_MS),
      judgingDeadline: new Date(now.getTime() + 5 * DAY_MS),
      closedAt: null,
      resultsPublishedAt: null,
    },
    {
      id: DEMO_IDS.rounds.digitalFinal,
      competitionId: DEMO_IDS.competitions.digitalImpact,
      seq: 1,
      name: "Vòng Chung kết",
      status: "DONE",
      opensAt: new Date(now.getTime() - 20 * DAY_MS),
      submissionDeadline: new Date(now.getTime() - 12 * DAY_MS),
      judgingDeadline: new Date(now.getTime() - 9 * DAY_MS),
      closedAt: new Date(now.getTime() - 12 * DAY_MS),
      resultsPublishedAt: new Date(now.getTime() - 7 * DAY_MS),
    },
  ] as const;

  for (const round of roundDefs) {
    await prisma.round.upsert({
      where: { id: round.id },
      update: {
        status: round.status,
        opensAt: round.opensAt,
        submissionDeadline: round.submissionDeadline,
        judgingDeadline: round.judgingDeadline,
        closedAt: round.closedAt,
        resultsPublishedAt: round.resultsPublishedAt,
      },
      create: round,
    });
  }

  const criteriaDefs = [
    {
      id: DEMO_IDS.rubric.startup1,
      competitionId: DEMO_IDS.competitions.startup,
      name: "Tính sáng tạo & điểm mới",
      description: "Mức độ khác biệt so với các giải pháp hiện có và góc nhìn mới về bài toán.",
      tieBreakPriority: 1,
      displayOrder: 1,
    },
    {
      id: DEMO_IDS.rubric.startup2,
      competitionId: DEMO_IDS.competitions.startup,
      name: "Giá trị thị trường",
      description: "Độ rõ ràng của nhóm khách hàng mục tiêu, nhu cầu thực và quy mô thị trường.",
      tieBreakPriority: 2,
      displayOrder: 2,
    },
    {
      id: DEMO_IDS.rubric.startup3,
      competitionId: DEMO_IDS.competitions.startup,
      name: "Tính khả thi kỹ thuật",
      description: "Độ phù hợp của công nghệ đề xuất, nguyên mẫu hiện có và khả năng làm chủ.",
      tieBreakPriority: 3,
      displayOrder: 3,
    },
    {
      id: DEMO_IDS.rubric.startup4,
      competitionId: DEMO_IDS.competitions.startup,
      name: "Khả năng triển khai",
      description: "Lộ trình thí điểm, nguồn lực dự kiến và mức độ sẵn sàng của đội ngũ.",
      tieBreakPriority: 4,
      displayOrder: 4,
    },
    {
      id: DEMO_IDS.rubric.hack1,
      competitionId: DEMO_IDS.competitions.hackathon,
      name: "Độ hoàn thiện nguyên mẫu",
      description: "Tính năng cốt lõi chạy được trong buổi demo và độ ổn định kỹ thuật.",
      tieBreakPriority: 1,
      displayOrder: 1,
    },
    {
      id: DEMO_IDS.rubric.hack2,
      competitionId: DEMO_IDS.competitions.hackathon,
      name: "Tác động đô thị",
      description: "Mức độ cải thiện thực tiễn cho sinh viên, người dân hoặc giao thông Đà Nẵng.",
      tieBreakPriority: 2,
      displayOrder: 2,
    },
    {
      id: DEMO_IDS.rubric.hack3,
      competitionId: DEMO_IDS.competitions.hackathon,
      name: "Trình bày & demo",
      description: "Cấu trúc bài thuyết trình mạch lạc, trả lời câu hỏi hội đồng thuyết phục.",
      tieBreakPriority: 3,
      displayOrder: 3,
    },
    {
      id: DEMO_IDS.rubric.digital1,
      competitionId: DEMO_IDS.competitions.digitalImpact,
      name: "Tác động giáo dục",
      description: "Hiệu quả nâng cao chất lượng học tập, nghiên cứu hoặc tiếp cận học liệu.",
      tieBreakPriority: 1,
      displayOrder: 1,
    },
    {
      id: DEMO_IDS.rubric.digital2,
      competitionId: DEMO_IDS.competitions.digitalImpact,
      name: "Giải pháp công nghệ",
      description: "Kiến trúc sản phẩm hợp lý, dễ sử dụng và bảo vệ dữ liệu sinh viên.",
      tieBreakPriority: 2,
      displayOrder: 2,
    },
    {
      id: DEMO_IDS.rubric.digital3,
      competitionId: DEMO_IDS.competitions.digitalImpact,
      name: "Khả năng nhân rộng",
      description: "Mức độ dễ triển khai liên khoa, liên trường trong toàn hệ thống ĐHĐN.",
      tieBreakPriority: 3,
      displayOrder: 3,
    },
    {
      id: DEMO_IDS.rubric.digital4,
      competitionId: DEMO_IDS.competitions.digitalImpact,
      name: "Tính bền vững",
      description: "Chi phí vận hành hợp lý và kế hoạch duy trì sau khi kết thúc cuộc thi.",
      tieBreakPriority: 4,
      displayOrder: 4,
    },
    {
      id: DEMO_IDS.rubric.bkshark1,
      competitionId: DEMO_IDS.competitions.bkshark2027,
      name: "Tiềm năng thị trường & tăng trưởng",
      description: "Dung lượng thị trường, bài toán khách hàng cấp thiết và động lực mở rộng.",
      tieBreakPriority: 1,
      displayOrder: 1,
    },
    {
      id: DEMO_IDS.rubric.bkshark2,
      competitionId: DEMO_IDS.competitions.bkshark2027,
      name: "Tính đổi mới sáng tạo",
      description: "Lợi thế khác biệt về công nghệ, dữ liệu hoặc mô hình kinh doanh.",
      tieBreakPriority: 2,
      displayOrder: 2,
    },
    {
      id: DEMO_IDS.rubric.bkshark3,
      competitionId: DEMO_IDS.competitions.bkshark2027,
      name: "Năng lực thực thi liên trường",
      description: "Sự bổ trợ vai trò giữa các thành viên kỹ thuật, kinh tế và thiết kế.",
      tieBreakPriority: 3,
      displayOrder: 3,
    },
    {
      id: DEMO_IDS.rubric.bkshark4,
      competitionId: DEMO_IDS.competitions.bkshark2027,
      name: "Mô hình tài chính & bền vững",
      description: "Cơ cấu doanh thu, chi phí thí điểm rõ ràng và khả năng gọi vốn.",
      tieBreakPriority: 4,
      displayOrder: 4,
    },
  ] as const;

  for (const c of criteriaDefs) {
    await prisma.rubricCriterion.upsert({
      where: { id: c.id },
      update: { name: c.name, description: c.description },
      create: c,
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Bốn đội thi (A ELIGIBLE, B RECRUITING mã DN26A8, C Giải Nhất, D ELIMINATED)
  // ---------------------------------------------------------------------------
  const inviteExpiresAt = new Date(now.getTime() + 7 * DAY_MS);
  const publishedAt = new Date(now.getTime() - 7 * DAY_MS);
  const teamCJoinedAt = new Date(now.getTime() - 20 * DAY_MS);

  await prisma.team.upsert({
    where: { id: DEMO_IDS.teams.teamA },
    update: {
      inviteCode: DEMO_INVITE_CODES.teamA,
      inviteExpiresAt,
      status: "ELIGIBLE",
    },
    create: {
      id: DEMO_IDS.teams.teamA,
      competitionId: DEMO_IDS.competitions.startup,
      name: "Đội Bách Việt AI",
      status: "ELIGIBLE",
      source: "DIRECT",
      neededAxis: "PEOPLE_EXPERIENCE",
      inviteCode: DEMO_INVITE_CODES.teamA,
      inviteExpiresAt,
      projectSummary:
        "Trợ lý cảnh báo ngập cục bộ và gợi ý lộ trình di chuyển an toàn theo thời gian thực tại Đà Nẵng.",
    },
  });

  await prisma.team.upsert({
    where: { id: DEMO_IDS.teams.teamBkshark },
    update: {
      inviteCode: DEMO_INVITE_CODES.teamBkshark,
      inviteExpiresAt,
    },
    create: {
      id: DEMO_IDS.teams.teamBkshark,
      competitionId: DEMO_IDS.competitions.bkshark2027,
      name: "Đội BKSHARK Pioneer",
      status: "RECRUITING",
      source: "DIRECT",
      neededAxis: "BUSINESS_MODEL",
      inviteCode: DEMO_INVITE_CODES.teamBkshark,
      inviteExpiresAt,
      projectSummary:
        "Nền tảng tối ưu chuỗi cung ứng nông sản sạch miền Trung cho BKSHARK 2027, đang tìm đồng đội mảng kinh doanh.",
    },
  });

  await prisma.team.upsert({
    where: { id: DEMO_IDS.teams.teamB },
    update: {
      inviteCode: DEMO_INVITE_CODES.teamB,
      inviteExpiresAt,
    },
    create: {
      id: DEMO_IDS.teams.teamB,
      competitionId: DEMO_IDS.competitions.hackathon,
      name: "Đội Cảm biến Đô thị",
      status: "RECRUITING",
      source: "DIRECT",
      neededAxis: "BUSINESS_MODEL",
      inviteCode: DEMO_INVITE_CODES.teamB,
      inviteExpiresAt,
      projectSummary:
        "Mạng lưới cảm biến tiết kiệm điện năng cho giảng đường và ký túc xá thông minh ĐHĐN.",
    },
  });

  await prisma.team.upsert({
    where: { id: DEMO_IDS.teams.teamC },
    update: { status: "ELIGIBLE" },
    create: {
      id: DEMO_IDS.teams.teamC,
      competitionId: DEMO_IDS.competitions.digitalImpact,
      name: "Đội Liên trường Xanh",
      status: "ELIGIBLE",
      source: "DROP_SESSION",
      projectSummary:
        "Nền tảng chia sẻ học liệu mở và lịch phòng tự học liên trường trong hệ thống ĐHĐN.",
    },
  });

  await prisma.team.upsert({
    where: { id: DEMO_IDS.teams.teamD },
    update: { status: "ELIGIBLE" },
    create: {
      id: DEMO_IDS.teams.teamD,
      competitionId: DEMO_IDS.competitions.digitalImpact,
      name: "Đội EdTech Khởi nguồn",
      status: "ELIGIBLE",
      source: "FEED",
      projectSummary:
        "Công cụ tạo bản đồ khái niệm hỗ trợ ôn thi đại cương cho sinh viên năm nhất.",
    },
  });

  // Đảm bảo Đội A (primary + partner), Đội B (chỉ recruiter NPC khác trường primary),
  // Đội C (primary + partner, joinedAt <= publishedAt), Đội D (extra + fourth).
  await ensureActiveTeamMember(prisma, {
    teamId: DEMO_IDS.teams.teamA,
    competitionId: DEMO_IDS.competitions.startup,
    userId: primary.id,
    universityId: primary.universityId,
    role: "LEADER",
    joinedAt: new Date(now.getTime() - 4 * DAY_MS),
  });
  await ensureActiveTeamMember(prisma, {
    teamId: DEMO_IDS.teams.teamA,
    competitionId: DEMO_IDS.competitions.startup,
    userId: partner.id,
    universityId: partner.universityId,
    role: "MEMBER",
    joinedAt: new Date(now.getTime() - 3 * DAY_MS),
  });

  await ensureActiveTeamMember(prisma, {
    teamId: DEMO_IDS.teams.teamBkshark,
    competitionId: DEMO_IDS.competitions.bkshark2027,
    userId: teamBRecruiter.id,
    universityId: teamBRecruiter.universityId,
    role: "LEADER",
    joinedAt: new Date(now.getTime() - 1 * DAY_MS),
  });

  await ensureActiveTeamMember(prisma, {
    teamId: DEMO_IDS.teams.teamB,
    competitionId: DEMO_IDS.competitions.hackathon,
    userId: teamBRecruiter.id,
    universityId: teamBRecruiter.universityId,
    role: "LEADER",
    joinedAt: new Date(now.getTime() - 2 * DAY_MS),
  });

  await ensureActiveTeamMember(prisma, {
    teamId: DEMO_IDS.teams.teamC,
    competitionId: DEMO_IDS.competitions.digitalImpact,
    userId: primary.id,
    universityId: primary.universityId,
    role: "LEADER",
    joinedAt: teamCJoinedAt,
  });
  await ensureActiveTeamMember(prisma, {
    teamId: DEMO_IDS.teams.teamC,
    competitionId: DEMO_IDS.competitions.digitalImpact,
    userId: partner.id,
    universityId: partner.universityId,
    role: "MEMBER",
    joinedAt: teamCJoinedAt,
  });

  await ensureActiveTeamMember(prisma, {
    teamId: DEMO_IDS.teams.teamD,
    competitionId: DEMO_IDS.competitions.digitalImpact,
    userId: extra.id,
    universityId: extra.universityId,
    role: "LEADER",
    joinedAt: teamCJoinedAt,
  });
  await ensureActiveTeamMember(prisma, {
    teamId: DEMO_IDS.teams.teamD,
    competitionId: DEMO_IDS.competitions.digitalImpact,
    userId: fourth.id,
    universityId: fourth.universityId,
    role: "MEMBER",
    joinedAt: teamCJoinedAt,
  });

  // ---------------------------------------------------------------------------
  // 4. Hồ sơ bài nộp, chấm điểm và kết quả công bố
  // ---------------------------------------------------------------------------
  const teamAFields = {
    solutionTitle: "Hệ thống cảnh báo ngập cục bộ theo thời gian thực tại Đà Nẵng",
    summary:
      "Kết hợp cảm biến mực nước chi phí thấp với dữ liệu cộng đồng nhằm cảnh báo sớm các điểm ngập và đề xuất lộ trình an toàn.",
    problemStatement:
      "Mùa mưa tại Đà Nẵng thường xảy ra ngập cục bộ nhanh ở các tuyến đường trũng quanh khu dân cư và trường đại học, gây ùn tắc và hỏng xe.",
    proposedSolution:
      "Triển khai 10 điểm đo thử nghiệm gửi dữ liệu mỗi 30 giây về bản đồ web công khai; đồng thời cho phép người dân xác nhận nhanh tình trạng ngập.",
    impactAndFeasibility:
      "Chi phí lắp đặt mỗi trạm thấp, dễ phối hợp cùng Đoàn Thanh niên và khu trọ sinh viên; dự kiến thí điểm 2 phường trong 8 tuần.",
  };
  const teamALinks = [
    { fieldKey: "repoUrl", url: repoUrl },
    { fieldKey: "slideUrl", url: slideUrl },
  ];

  await prisma.submission.upsert({
    where: { id: DEMO_IDS.submissions.teamA },
    update: {},
    create: {
      id: DEMO_IDS.submissions.teamA,
      teamId: DEMO_IDS.teams.teamA,
      roundId: DEMO_IDS.rounds.startupR1,
      status: "DRAFT",
      currentVersionNo: 2,
      submittedVersionNo: null,
    },
  });

  await prisma.submissionVersion.upsert({
    where: {
      submissionId_versionNo: { submissionId: DEMO_IDS.submissions.teamA, versionNo: 1 },
    },
    update: {},
    create: {
      submissionId: DEMO_IDS.submissions.teamA,
      versionNo: 1,
      source: "AUTOSAVE",
      createdById: primary.id,
      createdAt: new Date(now.getTime() - 2 * DAY_MS),
      content: {
        fields: {
          solutionTitle: teamAFields.solutionTitle,
          summary: teamAFields.summary,
          problemStatement: teamAFields.problemStatement,
        },
        links: [{ fieldKey: "repoUrl", url: repoUrl }],
      },
    },
  });

  await prisma.submissionVersion.upsert({
    where: {
      submissionId_versionNo: { submissionId: DEMO_IDS.submissions.teamA, versionNo: 2 },
    },
    update: {},
    create: {
      submissionId: DEMO_IDS.submissions.teamA,
      versionNo: 2,
      source: "MANUAL",
      createdById: primary.id,
      createdAt: new Date(now.getTime() - 6 * HOUR_MS),
      content: {
        fields: teamAFields,
        links: teamALinks,
      },
    },
  });

  for (const link of teamALinks) {
    const host = new URL(link.url).hostname.toLowerCase();
    await prisma.submissionLink.upsert({
      where: {
        submissionId_fieldKey: {
          submissionId: DEMO_IDS.submissions.teamA,
          fieldKey: link.fieldKey,
        },
      },
      update: {
        url: link.url,
        host,
        checkStatus: "PUBLIC_OK",
        failureReason: null,
        checkedAt: new Date(now.getTime() - 1 * HOUR_MS),
      },
      create: {
        submissionId: DEMO_IDS.submissions.teamA,
        fieldKey: link.fieldKey,
        url: link.url,
        host,
        checkStatus: "PUBLIC_OK",
        failureReason: null,
        checkedAt: new Date(now.getTime() - 1 * HOUR_MS),
      },
    });
  }

  // Bài nộp chính thức Đội C & D (Cuộc thi 3 · Vòng Chung kết DONE)
  const submittedAt = new Date(now.getTime() - 13 * DAY_MS);
  for (const item of [
    {
      id: DEMO_IDS.submissions.teamC,
      teamId: DEMO_IDS.teams.teamC,
      submittedById: primary.id,
      title: "Nền tảng học liệu mở & phòng tự học liên trường ĐHĐN",
      summary: "Đồng bộ học liệu mở và tình trạng chỗ trống thư viện của 9 trường thành viên.",
      assignmentId: DEMO_IDS.assignments.teamC,
      scoreId: DEMO_IDS.scores.teamC,
      average: "9.10",
      scores: [
        [DEMO_IDS.rubric.digital1, "9.5"],
        [DEMO_IDS.rubric.digital2, "9.0"],
        [DEMO_IDS.rubric.digital3, "9.0"],
        [DEMO_IDS.rubric.digital4, "8.9"],
      ] as const,
      resultId: DEMO_IDS.results.teamC,
      outcome: "AWARDED" as const,
      medal: "GOLD" as const,
      awardTitle: "Giải Nhất",
      rank: 1,
      publicSummary: "Đội có sản phẩm rõ nét, thí điểm liên trường thuyết phục.",
      councilComment: "Thiết kế gọn, lộ trình triển khai sát thực tế và dễ nhân rộng.",
    },
    {
      id: DEMO_IDS.submissions.teamD,
      teamId: DEMO_IDS.teams.teamD,
      submittedById: extra.id,
      title: "Bản đồ khái niệm ôn thi đại cương",
      summary: "Hệ thống sơ đồ hóa kiến thức cốt lõi môn Toán cao cấp và Vật lý đại cương.",
      assignmentId: DEMO_IDS.assignments.teamD,
      scoreId: DEMO_IDS.scores.teamD,
      average: "7.25",
      scores: [
        [DEMO_IDS.rubric.digital1, "7.5"],
        [DEMO_IDS.rubric.digital2, "7.0"],
        [DEMO_IDS.rubric.digital3, "7.5"],
        [DEMO_IDS.rubric.digital4, "7.0"],
      ] as const,
      resultId: DEMO_IDS.results.teamD,
      outcome: "ELIMINATED" as const,
      medal: null,
      awardTitle: null,
      rank: 2,
      publicSummary: "Ý tưởng hữu ích cho sinh viên năm nhất, cần bổ sung dữ liệu kiểm chứng.",
      councilComment: "Khuyến nghị tiếp tục hoàn thiện nguyên mẫu và chia sẻ trên Bảng tin.",
    },
  ]) {
    await prisma.submission.upsert({
      where: { id: item.id },
      update: { status: "SUBMITTED", submittedAt, currentVersionNo: 1, submittedVersionNo: 1 },
      create: {
        id: item.id,
        teamId: item.teamId,
        roundId: DEMO_IDS.rounds.digitalFinal,
        status: "SUBMITTED",
        currentVersionNo: 1,
        submittedVersionNo: 1,
        submittedAt,
        submittedById: item.submittedById,
      },
    });
    const manifestLinks = [{ fieldKey: "repoUrl", url: repoUrl }];
    await prisma.submissionVersion.upsert({
      where: { submissionId_versionNo: { submissionId: item.id, versionNo: 1 } },
      update: {},
      create: {
        submissionId: item.id,
        versionNo: 1,
        source: "OFFICIAL",
        createdById: item.submittedById,
        createdAt: submittedAt,
        content: {
          fields: {
            solutionTitle: item.title,
            summary: item.summary,
          },
          links: manifestLinks,
          linksSnapshot: manifestLinks,
          filesSnapshot: [],
        },
      },
    });
    await prisma.judgeAssignment.upsert({
      where: { id: item.assignmentId },
      update: { status: "LOCKED" },
      create: {
        id: item.assignmentId,
        competitionId: DEMO_IDS.competitions.digitalImpact,
        roundId: DEMO_IDS.rounds.digitalFinal,
        submissionId: item.id,
        judgeId: judge.id,
        status: "LOCKED",
        assignedById: btc.id,
      },
    });
    await prisma.score.upsert({
      where: { id: item.scoreId },
      update: { status: "LOCKED", average: item.average },
      create: {
        id: item.scoreId,
        assignmentId: item.assignmentId,
        submissionId: item.id,
        status: "LOCKED",
        average: item.average,
        comment: item.councilComment,
        lockedAt: new Date(now.getTime() - 9 * DAY_MS),
      },
    });
    for (const [criterionId, value] of item.scores) {
      await prisma.scoreItem.upsert({
        where: { scoreId_criterionId: { scoreId: item.scoreId, criterionId } },
        update: { value },
        create: { scoreId: item.scoreId, criterionId, value },
      });
    }
    await prisma.competitionResult.upsert({
      where: { id: item.resultId },
      update: {
        status: "PUBLISHED",
        outcome: item.outcome,
        medal: item.medal,
        awardTitle: item.awardTitle,
        averageScore: item.average,
        internalRank: item.rank,
        publishedAt,
      },
      create: {
        id: item.resultId,
        competitionId: DEMO_IDS.competitions.digitalImpact,
        roundId: DEMO_IDS.rounds.digitalFinal,
        teamId: item.teamId,
        status: "PUBLISHED",
        outcome: item.outcome,
        medal: item.medal,
        awardTitle: item.awardTitle,
        averageScore: item.average,
        internalRank: item.rank,
        publicSummary: item.publicSummary,
        councilComment: item.councilComment,
        postChoice: "NONE",
        publishedAt,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // 5. Bảng tin ý tưởng ẩn danh (4 bài, 7 bình luận, reactions, 3 kênh kết nối 72h)
  // ---------------------------------------------------------------------------
  const feedPosts = [
    {
      id: DEMO_IDS.feedPosts.p1,
      authorId: primary.id,
      competitionId: DEMO_IDS.competitions.startup,
      body: "Làm sao thiết kế cảnh báo ngập cục bộ cho sinh viên thuê trọ mà không cần lắp đặt phức tạp? Mình đang thử cảm biến mực nước kết hợp xác nhận cộng đồng.",
      alias: "Mây Sáng",
      createdAt: new Date(now.getTime() - 2 * DAY_MS),
    },
    {
      id: DEMO_IDS.feedPosts.p2,
      authorId: partner.id,
      competitionId: DEMO_IDS.competitions.hackathon,
      body: "Tụi mình muốn làm app đặt chung xe đạp điện giữa các ký túc xá ĐHĐN. Ai rành định giá gói tuần và quản lý rủi ro hỏng hóc thì góp ý giúp nhé!",
      alias: "Gió Biển",
      createdAt: new Date(now.getTime() - 36 * HOUR_MS),
    },
    {
      id: DEMO_IDS.feedPosts.p3,
      authorId: extra.id,
      competitionId: null,
      body: "Có nên làm kho chia sẻ thiết bị IoT và mạch thử nghiệm cũ giữa các CLB kỹ thuật của DUT, UTE và VKU? Chi phí linh kiện cho sinh viên năm 2–3 đang khá cao.",
      alias: "Sông Xanh",
      createdAt: new Date(now.getTime() - 18 * HOUR_MS),
    },
    {
      id: DEMO_IDS.feedPosts.p4,
      authorId: fourth.id,
      competitionId: DEMO_IDS.competitions.startup,
      body: "Ý tưởng nền tảng kết nối thực tập nghiên cứu ngắn hạn 6 tuần giữa lab và sinh viên năm 2. Rủi ro lớn nhất là giữ tiến độ đều khi vào mùa thi cuối kỳ.",
      alias: "Nắng Mới",
      createdAt: new Date(now.getTime() - 6 * HOUR_MS),
    },
    {
      id: DEMO_IDS.feedPosts.p5,
      authorId: teamBRecruiter.id,
      competitionId: DEMO_IDS.competitions.bkshark2027,
      body: "Mùa BKSHARK 2027 tụi mình muốn làm sản phẩm tối ưu chi phí vận chuyển nông sản miền Trung. Đã có phần kỹ thuật, rất cần bạn trường khác góp ý mô hình kinh doanh!",
      alias: "Sóng Mới",
      createdAt: new Date(now.getTime() - 2 * HOUR_MS),
    },
  ] as const;

  for (const post of feedPosts) {
    await prisma.feedPost.upsert({
      where: { id: post.id },
      update: { status: "VISIBLE", body: post.body },
      create: {
        id: post.id,
        authorId: post.authorId,
        competitionId: post.competitionId,
        body: post.body,
        status: "VISIBLE",
        source: "DIRECT",
        createdAt: post.createdAt,
        updatedAt: post.createdAt,
      },
    });
    await upsertFeedAlias(prisma, post.id, post.authorId, post.alias);
  }

  const comments = [
    {
      id: DEMO_IDS.feedComments.c1,
      postId: DEMO_IDS.feedPosts.p1,
      authorId: partner.id,
      alias: "Trăng Ấm",
      directionTag: "JOIN_TEAM",
      body: "Mình đang làm mảng UX & bản đồ tương tác, nếu đội cần thử nghiệm giao diện cảnh báo nhanh trên điện thoại thì kết nối nhé!",
      createdAt: new Date(now.getTime() - 40 * HOUR_MS),
    },
    {
      id: DEMO_IDS.feedComments.c2,
      postId: DEMO_IDS.feedPosts.p1,
      authorId: extra.id,
      alias: "Suối Trong",
      directionTag: "TECH_CONTRIBUTION",
      body: "Có thể gắn cảm biến siêu âm trong ống PVC để tránh nước mưa tạt trực tiếp và giảm sai số khi có sóng xe đi qua.",
      createdAt: new Date(now.getTime() - 32 * HOUR_MS),
    },
    {
      id: DEMO_IDS.feedComments.c3,
      postId: DEMO_IDS.feedPosts.p1,
      authorId: fourth.id,
      alias: "Hoa Sớm",
      directionTag: "RISK",
      body: "Cần tính thêm nguồn điện dự phòng khi mất điện cục bộ lúc mưa lớn, nếu không đúng lúc cần nhất hệ thống sẽ ngừng báo.",
      createdAt: new Date(now.getTime() - 28 * HOUR_MS),
    },
    {
      id: DEMO_IDS.feedComments.c4,
      postId: DEMO_IDS.feedPosts.p2,
      authorId: primary.id,
      alias: "Đồi Thu",
      directionTag: "BUSINESS_CRITIQUE",
      body: "Nên thử gói đặt cọc nhẹ kèm ưu đãi theo nhóm ký túc xá thay vì thu phí từng lượt để giữ tỷ lệ quay lại cao hơn.",
      createdAt: new Date(now.getTime() - 24 * HOUR_MS),
    },
    {
      id: DEMO_IDS.feedComments.c5,
      postId: DEMO_IDS.feedPosts.p3,
      authorId: primary.id,
      alias: "Tre Mát",
      directionTag: "TECH_CONTRIBUTION",
      body: "Dán mã QR theo từng bộ kit để ghi nhận người mượn và trạng thái kiểm thử sau khi trả là quản lý gọn nhất.",
      createdAt: new Date(now.getTime() - 12 * HOUR_MS),
    },
    {
      id: DEMO_IDS.feedComments.c6,
      postId: DEMO_IDS.feedPosts.p4,
      authorId: partner.id,
      alias: "Lá Non",
      directionTag: "BUSINESS_CRITIQUE",
      body: "Chia nhỏ đầu việc thành từng tuần có mốc nghiệm thu rõ ràng sẽ giúp sinh viên không bị bỏ cuộc giữa kỳ thi.",
      createdAt: new Date(now.getTime() - 4 * HOUR_MS),
    },
    {
      id: DEMO_IDS.feedComments.c7,
      postId: DEMO_IDS.feedPosts.p4,
      authorId: primary.id,
      alias: "Sao Bạc",
      directionTag: "JOIN_TEAM",
      body: "Rất thích mô hình này! Mình muốn trao đổi thêm cách kết nối với các CLB học thuật để tạo nguồn đề tài ổn định.",
      createdAt: new Date(now.getTime() - 3 * HOUR_MS),
    },
    {
      id: DEMO_IDS.feedComments.c8,
      postId: DEMO_IDS.feedPosts.p5,
      authorId: partner.id,
      alias: "Cát Ấm",
      directionTag: "JOIN_TEAM",
      body: "Hướng BKSHARK 2027 này thực tế quá! Hẹn gặp nhóm ở phiên ghép đội sáng mai 08:00–12:00 nhé.",
      createdAt: new Date(now.getTime() - 1 * HOUR_MS),
    },
  ] as const;

  for (const comment of comments) {
    await upsertFeedAlias(prisma, comment.postId, comment.authorId, comment.alias);
    await prisma.feedComment.upsert({
      where: { id: comment.id },
      update: { status: "VISIBLE", body: comment.body },
      create: {
        id: comment.id,
        postId: comment.postId,
        authorId: comment.authorId,
        directionTag: comment.directionTag,
        body: comment.body,
        status: "VISIBLE",
        createdAt: comment.createdAt,
      },
    });
  }

  for (const reaction of [
    { postId: DEMO_IDS.feedPosts.p1, userId: partner.id, kind: "FEASIBLE" },
    { postId: DEMO_IDS.feedPosts.p1, userId: extra.id, kind: "IMPACTFUL" },
    { postId: DEMO_IDS.feedPosts.p2, userId: primary.id, kind: "CREATIVE" },
    { postId: DEMO_IDS.feedPosts.p3, userId: primary.id, kind: "FEASIBLE" },
    { postId: DEMO_IDS.feedPosts.p4, userId: partner.id, kind: "NEEDS_WORK" },
  ] as const) {
    await prisma.feedReaction.upsert({
      where: {
        postId_userId_kind: {
          postId: reaction.postId,
          userId: reaction.userId,
          kind: reaction.kind,
        },
      },
      update: {},
      create: reaction,
    });
  }

  // 3 kênh kết nối 72 giờ (REQUESTED, OPEN có tin chưa đọc, REVEALED)
  const openExpiresAt = new Date(now.getTime() + 60 * HOUR_MS);
  const openRevealDeadline = new Date(openExpiresAt.getTime() + 24 * HOUR_MS);
  const revExpiresAt = new Date(now.getTime() + 24 * HOUR_MS);
  const revRevealDeadline = new Date(revExpiresAt.getTime() + 24 * HOUR_MS);
  const purgeAfter90d = new Date(now.getTime() + 90 * DAY_MS);

  await prisma.feedConnection.upsert({
    where: { id: DEMO_IDS.feedConnections.requested },
    update: { status: "REQUESTED", requestExpiresAt: new Date(now.getTime() + 48 * HOUR_MS) },
    create: {
      id: DEMO_IDS.feedConnections.requested,
      postId: DEMO_IDS.feedPosts.p1,
      commentId: DEMO_IDS.feedComments.c1,
      posterId: primary.id,
      commenterId: partner.id,
      requesterId: partner.id,
      status: "REQUESTED",
      requestExpiresAt: new Date(now.getTime() + 48 * HOUR_MS),
    },
  });

  await prisma.feedConnection.upsert({
    where: { id: DEMO_IDS.feedConnections.open },
    update: {
      status: "OPEN",
      openedAt: new Date(now.getTime() - 12 * HOUR_MS),
      expiresAt: openExpiresAt,
      revealDeadline: openRevealDeadline,
    },
    create: {
      id: DEMO_IDS.feedConnections.open,
      postId: DEMO_IDS.feedPosts.p2,
      commentId: DEMO_IDS.feedComments.c4,
      posterId: partner.id,
      commenterId: primary.id,
      requesterId: partner.id,
      status: "OPEN",
      requestExpiresAt: new Date(now.getTime() + 36 * HOUR_MS),
      openedAt: new Date(now.getTime() - 12 * HOUR_MS),
      expiresAt: openExpiresAt,
      revealDeadline: openRevealDeadline,
    },
  });

  for (const msg of [
    {
      id: DEMO_IDS.feedMessages.open1,
      connectionId: DEMO_IDS.feedConnections.open,
      senderId: partner.id,
      body: "Chào bạn, góp ý về gói tuần cho nhóm ký túc xá rất hay! Bạn có muốn thử tính mô hình chi phí cùng mình không?",
      createdAt: new Date(now.getTime() - 10 * HOUR_MS),
    },
    {
      id: DEMO_IDS.feedMessages.open2,
      connectionId: DEMO_IDS.feedConnections.open,
      senderId: primary.id,
      body: "Có nhé! Mình từng khảo sát khoảng 40 bạn ở khu trọ gần trường, tối nay mình gửi tóm tắt số liệu nhé.",
      createdAt: new Date(now.getTime() - 8 * HOUR_MS),
    },
    {
      id: DEMO_IDS.feedMessages.open3,
      connectionId: DEMO_IDS.feedConnections.open,
      senderId: partner.id,
      body: "Tuyệt quá, nếu hợp định hướng thì tụi mình có thể bấm Xem danh tính để trao đổi sâu hơn.",
      createdAt: new Date(now.getTime() - 1 * HOUR_MS),
    },
  ] as const) {
    await prisma.feedConnectionMessage.upsert({
      where: { id: msg.id },
      update: { body: msg.body, purgeAfter: purgeAfter90d },
      create: {
        ...msg,
        isHidden: false,
        purgeAfter: purgeAfter90d,
      },
    });
  }

  await prisma.feedConnection.upsert({
    where: { id: DEMO_IDS.feedConnections.revealed },
    update: {
      status: "REVEALED",
      openedAt: new Date(now.getTime() - 48 * HOUR_MS),
      expiresAt: revExpiresAt,
      revealDeadline: revRevealDeadline,
      revealByPoster: true,
      revealByCommenter: true,
      revealedAt: new Date(now.getTime() - 24 * HOUR_MS),
    },
    create: {
      id: DEMO_IDS.feedConnections.revealed,
      postId: DEMO_IDS.feedPosts.p4,
      commentId: DEMO_IDS.feedComments.c7,
      posterId: fourth.id,
      commenterId: primary.id,
      requesterId: primary.id,
      status: "REVEALED",
      requestExpiresAt: new Date(now.getTime() + 12 * HOUR_MS),
      openedAt: new Date(now.getTime() - 48 * HOUR_MS),
      expiresAt: revExpiresAt,
      revealDeadline: revRevealDeadline,
      revealByPoster: true,
      revealByCommenter: true,
      revealedAt: new Date(now.getTime() - 24 * HOUR_MS),
    },
  });

  for (const msg of [
    {
      id: DEMO_IDS.feedMessages.rev1,
      connectionId: DEMO_IDS.feedConnections.revealed,
      senderId: fourth.id,
      body: "Hai bên đã đồng ý xem danh tính rồi, rất vui được kết nối cùng bạn cho mùa thi tới!",
      createdAt: new Date(now.getTime() - 23 * HOUR_MS),
    },
    {
      id: DEMO_IDS.feedMessages.rev2,
      connectionId: DEMO_IDS.feedConnections.revealed,
      senderId: primary.id,
      body: "Mình cũng rất vui, cuối tuần này hẹn gặp bàn khung đề tài nhé.",
      createdAt: new Date(now.getTime() - 22 * HOUR_MS),
    },
  ] as const) {
    await prisma.feedConnectionMessage.upsert({
      where: { id: msg.id },
      update: { body: msg.body, purgeAfter: purgeAfter90d },
      create: {
        ...msg,
        isHidden: false,
        purgeAfter: purgeAfter90d,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // 6. Phiên ghép đội ẩn danh
  // - 13 khung BKSHARK 2027 tối nay (18:00–24:00 UTC+7, mỗi 30 phút) & 9 khung sáng ngày mai
  //   (08:00–12:00 UTC+7, mỗi 30 phút): KHÔNG có đăng ký NPC để sinh viên thật chỉ ghép với sinh viên thật.
  // - Kèm phiên sắp mở chung, phiên đã đóng có kênh 7 ngày + Thẻ tổng kết, lịch sử 4 trục, tùy chọn phòng thử 15 phút.
  // ---------------------------------------------------------------------------
  const bksharkEveningSlots = resolveEveningDropSlotsVn(now, options.eveningDropDate);
  const bksharkMorningSlots = resolveMorningDropSlotsVn(now, options.dropDate);
  for (const slot of [...bksharkEveningSlots, ...bksharkMorningSlots]) {
    await prisma.dropSession.upsert({
      where: { id: slot.id },
      update: {
        competitionId: DEMO_IDS.competitions.bkshark2027,
        startsAt: slot.startsAt,
        status: "SCHEDULED",
        isTrial: false,
        promptSnapshot: bksharkDropPrompt,
      },
      create: {
        id: slot.id,
        competitionId: DEMO_IDS.competitions.bkshark2027,
        startsAt: slot.startsAt,
        batch: 0,
        status: "SCHEDULED",
        isTrial: false,
        promptSnapshot: bksharkDropPrompt,
      },
    });
  }

  const upcomingStartsAt = new Date(now.getTime() + 6 * HOUR_MS);
  await prisma.dropSession.upsert({
    where: { id: DEMO_IDS.dropSessions.upcoming },
    update: { startsAt: upcomingStartsAt, status: "SCHEDULED" },
    create: {
      id: DEMO_IDS.dropSessions.upcoming,
      competitionId: DEMO_IDS.competitions.startup,
      startsAt: upcomingStartsAt,
      batch: 0,
      status: "SCHEDULED",
      isTrial: false,
      promptSnapshot:
        "Đề xuất ý tưởng công nghệ hoặc mô hình dịch vụ giải quyết một bài toán thực tế tại Đà Nẵng cho sinh viên hoặc hộ kinh doanh nhỏ.",
    },
  });

  for (const reg of [
    {
      user: partner,
      statement:
        "Theo mình nút thắt lớn nhất là thói quen sử dụng của chủ quán nhỏ; giải pháp nên ưu tiên thao tác trong 30 giây thay vì nhiều báo cáo.",
      primaryAxis: "BUSINESS_MODEL",
      secondaryAxis: "PEOPLE_EXPERIENCE",
    },
    {
      user: extra,
      statement:
        "Mình ưu tiên phần cứng bền và dễ thay thế tại địa phương để không phụ thuộc chuỗi cung ứng xa khi triển khai thí điểm.",
      primaryAxis: "OPERATIONS_POLICY",
      secondaryAxis: "TECH_DATA",
    },
  ] as const) {
    await prisma.dropRegistration.upsert({
      where: {
        sessionId_userId: { sessionId: DEMO_IDS.dropSessions.upcoming, userId: reg.user.id },
      },
      update: { filterStatus: "ACCEPTED", confirmedAt: new Date(now.getTime() - 30 * MIN_MS) },
      create: {
        sessionId: DEMO_IDS.dropSessions.upcoming,
        userId: reg.user.id,
        kind: "INDIVIDUAL",
        teamId: null,
        universityId: reg.user.universityId,
        statement: reg.statement,
        primaryAxis: reg.primaryAxis,
        secondaryAxis: reg.secondaryAxis,
        filterStatus: "ACCEPTED",
        rejectReason: [],
        confirmedAt: new Date(now.getTime() - 30 * MIN_MS),
      },
    });
  }

  // Phiên 2: đã đóng gần đây → tạo kênh 7 ngày OPEN + Thẻ tổng kết cho primary và partner
  const recentStartsAt = new Date(now.getTime() - 2 * DAY_MS);
  await prisma.dropSession.upsert({
    where: { id: DEMO_IDS.dropSessions.closedRecent },
    update: { startsAt: recentStartsAt, status: "CLOSED" },
    create: {
      id: DEMO_IDS.dropSessions.closedRecent,
      competitionId: DEMO_IDS.competitions.startup,
      startsAt: recentStartsAt,
      batch: 0,
      status: "CLOSED",
      isTrial: false,
      promptSnapshot:
        "Làm thế nào để sinh viên năm nhất dễ tiếp cận các nhóm nghiên cứu liên trường ngay từ học kỳ hai?",
      matchedAt: recentStartsAt,
      closedAt: new Date(recentStartsAt.getTime() + 15 * MIN_MS),
    },
  });

  const primaryRecentReg = await prisma.dropRegistration.upsert({
    where: {
      sessionId_userId: { sessionId: DEMO_IDS.dropSessions.closedRecent, userId: primary.id },
    },
    update: { filterStatus: "ACCEPTED" },
    create: {
      sessionId: DEMO_IDS.dropSessions.closedRecent,
      userId: primary.id,
      kind: "INDIVIDUAL",
      teamId: null,
      universityId: primary.universityId,
      statement:
        "Xây dựng cổng ghép cặp đề tài theo kỹ năng thay vì chỉ theo lớp học phần để tăng cơ hội hợp tác liên trường.",
      primaryAxis: "TECH_DATA",
      secondaryAxis: "PEOPLE_EXPERIENCE",
      filterStatus: "ACCEPTED",
      rejectReason: [],
      confirmedAt: new Date(recentStartsAt.getTime() - 15 * MIN_MS),
    },
  });

  const partnerRecentReg = await prisma.dropRegistration.upsert({
    where: {
      sessionId_userId: { sessionId: DEMO_IDS.dropSessions.closedRecent, userId: partner.id },
    },
    update: { filterStatus: "ACCEPTED" },
    create: {
      sessionId: DEMO_IDS.dropSessions.closedRecent,
      userId: partner.id,
      kind: "INDIVIDUAL",
      teamId: null,
      universityId: partner.universityId,
      statement:
        "Điều khó nhất là giữ cam kết trong 6 tuần đầu; nên có lộ trình mốc nhỏ hàng tuần gắn với CLB học thuật.",
      primaryAxis: "BUSINESS_MODEL",
      secondaryAxis: "OPERATIONS_POLICY",
      filterStatus: "ACCEPTED",
      rejectReason: [],
      confirmedAt: new Date(recentStartsAt.getTime() - 10 * MIN_MS),
    },
  });

  await prisma.dropRoom.upsert({
    where: { id: DEMO_IDS.dropRooms.closedRecent },
    update: { status: "CLOSED", outcome: "CONNECTION_SAVED" },
    create: {
      id: DEMO_IDS.dropRooms.closedRecent,
      sessionId: DEMO_IDS.dropSessions.closedRecent,
      kind: "ONE_ON_ONE",
      teamId: null,
      status: "CLOSED",
      outcome: "CONNECTION_SAVED",
      discussionEndsAt: new Date(recentStartsAt.getTime() + 12 * MIN_MS),
      choiceEndsAt: new Date(recentStartsAt.getTime() + 15 * MIN_MS),
      closedAt: new Date(recentStartsAt.getTime() + 15 * MIN_MS),
    },
  });

  const p1Part = await prisma.dropParticipant.upsert({
    where: {
      sessionId_userId: { sessionId: DEMO_IDS.dropSessions.closedRecent, userId: primary.id },
    },
    update: {},
    create: {
      sessionId: DEMO_IDS.dropSessions.closedRecent,
      roomId: DEMO_IDS.dropRooms.closedRecent,
      userId: primary.id,
      registrationId: primaryRecentReg.id,
      side: "SOLO",
      alias: "Cú Công nghệ",
      isDecider: true,
    },
  });
  const p2Part = await prisma.dropParticipant.upsert({
    where: {
      sessionId_userId: { sessionId: DEMO_IDS.dropSessions.closedRecent, userId: partner.id },
    },
    update: {},
    create: {
      sessionId: DEMO_IDS.dropSessions.closedRecent,
      roomId: DEMO_IDS.dropRooms.closedRecent,
      userId: partner.id,
      registrationId: partnerRecentReg.id,
      side: "SOLO",
      alias: "Cáo Kinh doanh",
      isDecider: true,
    },
  });

  for (const msg of [
    {
      id: DEMO_IDS.dropMessages.sys1,
      participantId: null,
      kind: "SYSTEM_PROMPT" as const,
      body: "Câu hỏi gợi mở: Hai hướng tiếp cận của hai bạn bổ sung cho nhau ở điểm nào nhất?",
      isPinned: false,
      createdAt: new Date(recentStartsAt.getTime() + 1 * MIN_MS),
    },
    {
      id: DEMO_IDS.dropMessages.u1,
      participantId: p1Part.id,
      kind: "USER" as const,
      body: "Mình thấy bộ lọc kỹ năng giúp ghép đúng người, còn mốc nhỏ hàng tuần giúp cả đội không bị chệch tiến độ.",
      isPinned: true,
      createdAt: new Date(recentStartsAt.getTime() + 3 * MIN_MS),
    },
    {
      id: DEMO_IDS.dropMessages.u2,
      participantId: p2Part.id,
      kind: "USER" as const,
      body: "Đúng rồi! Thử nghiệm trước ở 2 CLB trong 4 tuần sẽ cho số liệu thực tế rõ ràng trước khi mở rộng toàn ĐHĐN.",
      isPinned: true,
      createdAt: new Date(recentStartsAt.getTime() + 5 * MIN_MS),
    },
    {
      id: DEMO_IDS.dropMessages.u3,
      participantId: p1Part.id,
      kind: "USER" as const,
      body: "Mình lưu kết nối 7 ngày để hai bên trao đổi thêm khung sản phẩm nhé.",
      isPinned: false,
      createdAt: new Date(recentStartsAt.getTime() + 8 * MIN_MS),
    },
    {
      id: DEMO_IDS.dropMessages.u4,
      participantId: p2Part.id,
      kind: "USER" as const,
      body: "Nhất trí luôn!",
      isPinned: false,
      createdAt: new Date(recentStartsAt.getTime() + 9 * MIN_MS),
    },
  ]) {
    await prisma.dropMessage.upsert({
      where: { id: msg.id },
      update: { purgeAfter: purgeAfter90d },
      create: {
        id: msg.id,
        roomId: DEMO_IDS.dropRooms.closedRecent,
        participantId: msg.participantId,
        kind: msg.kind,
        body: msg.body,
        isPinned: msg.isPinned,
        piiFlagged: false,
        isHidden: false,
        createdAt: msg.createdAt,
        purgeAfter: purgeAfter90d,
      },
    });
  }

  for (const part of [p1Part, p2Part]) {
    await prisma.dropRevealChoice.upsert({
      where: {
        roomId_participantId: {
          roomId: DEMO_IDS.dropRooms.closedRecent,
          participantId: part.id,
        },
      },
      update: { choice: "SAVE_CONNECTION" },
      create: {
        roomId: DEMO_IDS.dropRooms.closedRecent,
        participantId: part.id,
        choice: "SAVE_CONNECTION",
        chosenAt: new Date(recentStartsAt.getTime() + 14 * MIN_MS),
      },
    });
  }

  await prisma.savedConnection.upsert({
    where: { id: DEMO_IDS.savedConnections.recent },
    update: { status: "OPEN", expiresAt: new Date(now.getTime() + 5 * DAY_MS) },
    create: {
      id: DEMO_IDS.savedConnections.recent,
      roomId: DEMO_IDS.dropRooms.closedRecent,
      status: "OPEN",
      expiresAt: new Date(now.getTime() + 5 * DAY_MS),
      createdAt: new Date(recentStartsAt.getTime() + 15 * MIN_MS),
    },
  });

  for (const sm of [
    {
      id: DEMO_IDS.savedMessages.m1,
      participantId: p1Part.id,
      body: "Chào Cáo Kinh doanh! Mình đã tổng hợp lại hai ý đã ghim để hai bên cùng xem.",
      createdAt: new Date(now.getTime() - 1 * DAY_MS),
    },
    {
      id: DEMO_IDS.savedMessages.m2,
      participantId: p2Part.id,
      body: "Mình đang viết thử kế hoạch thí điểm 4 tuần, lát mình chia sẻ khung câu hỏi khảo sát nhé.",
      createdAt: new Date(now.getTime() - 18 * HOUR_MS),
    },
    {
      id: DEMO_IDS.savedMessages.m3,
      participantId: p2Part.id,
      body: "Bạn thấy nên bắt đầu từ mảng học liệu hay mảng tìm nhóm đồ án trước?",
      createdAt: new Date(now.getTime() - 3 * HOUR_MS),
    },
  ]) {
    await prisma.savedConnectionMessage.upsert({
      where: { id: sm.id },
      update: { body: sm.body, purgeAfter: purgeAfter90d },
      create: {
        id: sm.id,
        connectionId: DEMO_IDS.savedConnections.recent,
        participantId: sm.participantId,
        body: sm.body,
        isHidden: false,
        createdAt: sm.createdAt,
        purgeAfter: purgeAfter90d,
      },
    });
  }

  const pinnedPoints = [
    {
      alias: "Cú Công nghệ",
      body: "Bộ lọc kỹ năng giúp ghép đúng người, còn mốc nhỏ hàng tuần giúp cả đội không bị chệch tiến độ.",
    },
    {
      alias: "Cáo Kinh doanh",
      body: "Thử nghiệm trước ở 2 CLB trong 4 tuần sẽ cho số liệu thực tế rõ ràng trước khi mở rộng toàn ĐHĐN.",
    },
  ];
  await prisma.takeawayCard.upsert({
    where: { userId_roomId: { userId: primary.id, roomId: DEMO_IDS.dropRooms.closedRecent } },
    update: { pinnedPoints, isPublic: true },
    create: {
      id: DEMO_IDS.takeawayCards.primary,
      userId: primary.id,
      roomId: DEMO_IDS.dropRooms.closedRecent,
      prompt:
        "Làm thế nào để sinh viên năm nhất dễ tiếp cận các nhóm nghiên cứu liên trường ngay từ học kỳ hai?",
      ownStatement:
        "Xây dựng cổng ghép cặp đề tài theo kỹ năng thay vì chỉ theo lớp học phần để tăng cơ hội hợp tác liên trường.",
      pinnedPoints,
      isPublic: true,
    },
  });
  await prisma.takeawayCard.upsert({
    where: { userId_roomId: { userId: partner.id, roomId: DEMO_IDS.dropRooms.closedRecent } },
    update: { pinnedPoints, isPublic: true },
    create: {
      id: DEMO_IDS.takeawayCards.partner,
      userId: partner.id,
      roomId: DEMO_IDS.dropRooms.closedRecent,
      prompt:
        "Làm thế nào để sinh viên năm nhất dễ tiếp cận các nhóm nghiên cứu liên trường ngay từ học kỳ hai?",
      ownStatement:
        "Điều khó nhất là giữ cam kết trong 6 tuần đầu; nên có lộ trình mốc nhỏ hàng tuần gắn với CLB học thuật.",
      pinnedPoints,
      isPublic: true,
    },
  });

  // Phiên 3: lịch sử để biểu đồ 4 trục tư duy trên /me phong phú
  const historyStartsAt = new Date(now.getTime() - 9 * DAY_MS);
  await prisma.dropSession.upsert({
    where: { id: DEMO_IDS.dropSessions.closedHistory },
    update: { startsAt: historyStartsAt, status: "CLOSED" },
    create: {
      id: DEMO_IDS.dropSessions.closedHistory,
      competitionId: DEMO_IDS.competitions.digitalImpact,
      startsAt: historyStartsAt,
      batch: 0,
      status: "CLOSED",
      isTrial: false,
      promptSnapshot: "Cải thiện trải nghiệm học liệu mở liên trường cho sinh viên ĐHĐN.",
      matchedAt: historyStartsAt,
      closedAt: new Date(historyStartsAt.getTime() + 15 * MIN_MS),
    },
  });
  await prisma.dropRegistration.upsert({
    where: {
      sessionId_userId: { sessionId: DEMO_IDS.dropSessions.closedHistory, userId: primary.id },
    },
    update: { filterStatus: "ACCEPTED" },
    create: {
      sessionId: DEMO_IDS.dropSessions.closedHistory,
      userId: primary.id,
      kind: "INDIVIDUAL",
      teamId: null,
      universityId: primary.universityId,
      statement:
        "Ưu tiên cấu trúc dữ liệu học liệu nhẹ, tìm kiếm nhanh theo mã học phần và chuẩn hóa quyền chia sẻ giữa các khoa.",
      primaryAxis: "TECH_DATA",
      secondaryAxis: "OPERATIONS_POLICY",
      filterStatus: "ACCEPTED",
      rejectReason: [],
      confirmedAt: new Date(historyStartsAt.getTime() - 20 * MIN_MS),
    },
  });

  // Phiên 4 (tùy chọn): phòng ghép đội thử 15 phút đang mở ngay để demo chat WebSocket
  let liveRoomId: string | null = null;
  if (withLiveRoom) {
    const liveStartsAt = new Date(now.getTime() - 1 * MIN_MS);
    const discussionEndsAt = new Date(now.getTime() + 15 * MIN_MS);
    const choiceEndsAt = new Date(now.getTime() + 18 * MIN_MS);
    await prisma.dropSession.upsert({
      where: { id: DEMO_IDS.dropSessions.liveTrial },
      update: { startsAt: liveStartsAt, status: "DISCUSSING", isTrial: true },
      create: {
        id: DEMO_IDS.dropSessions.liveTrial,
        competitionId: DEMO_IDS.competitions.startup,
        startsAt: liveStartsAt,
        batch: 0,
        status: "DISCUSSING",
        isTrial: true,
        promptSnapshot:
          "Đề xuất ý tưởng công nghệ hoặc mô hình dịch vụ giải quyết một bài toán thực tế tại Đà Nẵng cho sinh viên hoặc hộ kinh doanh nhỏ.",
        matchedAt: liveStartsAt,
      },
    });
    await prisma.dropRoom.upsert({
      where: { id: DEMO_IDS.dropRooms.liveTrial },
      update: {
        status: "DISCUSSING",
        outcome: null,
        discussionEndsAt,
        choiceEndsAt,
        closedAt: null,
      },
      create: {
        id: DEMO_IDS.dropRooms.liveTrial,
        sessionId: DEMO_IDS.dropSessions.liveTrial,
        kind: "ONE_ON_ONE",
        teamId: null,
        status: "DISCUSSING",
        outcome: null,
        discussionEndsAt,
        choiceEndsAt,
      },
    });
    const lp1 = await prisma.dropParticipant.upsert({
      where: {
        sessionId_userId: { sessionId: DEMO_IDS.dropSessions.liveTrial, userId: primary.id },
      },
      update: {},
      create: {
        sessionId: DEMO_IDS.dropSessions.liveTrial,
        roomId: DEMO_IDS.dropRooms.liveTrial,
        userId: primary.id,
        side: "SOLO",
        alias: "Sáo Công nghệ",
        isDecider: true,
      },
    });
    await prisma.dropParticipant.upsert({
      where: {
        sessionId_userId: { sessionId: DEMO_IDS.dropSessions.liveTrial, userId: partner.id },
      },
      update: {},
      create: {
        sessionId: DEMO_IDS.dropSessions.liveTrial,
        roomId: DEMO_IDS.dropRooms.liveTrial,
        userId: partner.id,
        side: "SOLO",
        alias: "Hươu Kinh doanh",
        isDecider: true,
      },
    });
    await prisma.dropMessage.upsert({
      where: { id: DEMO_IDS.dropMessages.liveSys },
      update: { purgeAfter: purgeAfter90d },
      create: {
        id: DEMO_IDS.dropMessages.liveSys,
        roomId: DEMO_IDS.dropRooms.liveTrial,
        participantId: null,
        kind: "SYSTEM_PROMPT",
        body: "Phòng thử demo: Hãy thử nhắn tin hai chiều, ghim ý hay rồi chuyển sang bước lựa chọn cuối phiên.",
        isPinned: false,
        piiFlagged: false,
        isHidden: false,
        createdAt: liveStartsAt,
        purgeAfter: purgeAfter90d,
      },
    });
    await prisma.dropMessage.upsert({
      where: { id: DEMO_IDS.dropMessages.liveU1 },
      update: { purgeAfter: purgeAfter90d },
      create: {
        id: DEMO_IDS.dropMessages.liveU1,
        roomId: DEMO_IDS.dropRooms.liveTrial,
        participantId: lp1.id,
        kind: "USER",
        body: "Xin chào! Mình là Sáo Công nghệ, đang thử luồng thảo luận trực tiếp.",
        isPinned: false,
        piiFlagged: false,
        isHidden: false,
        createdAt: new Date(liveStartsAt.getTime() + 15_000),
        purgeAfter: purgeAfter90d,
      },
    });
    liveRoomId = DEMO_IDS.dropRooms.liveTrial;
  }

  // ---------------------------------------------------------------------------
  // 7. Đồ án PBL & Thông báo chưa đọc cho tài khoản chính
  // ---------------------------------------------------------------------------
  await prisma.pblProject.upsert({
    where: { id: DEMO_IDS.pblProjects.p1 },
    update: { competitionId: DEMO_IDS.competitions.startup, linkUrl: repoUrl },
    create: {
      id: DEMO_IDS.pblProjects.p1,
      userId: primary.id,
      title: "Hệ thống cảnh báo ngập cục bộ từ cảm biến IoT",
      courseName: "PBL 4 · Hệ thống nhúng & IoT",
      year: 2026,
      semester: "HK1",
      summary: "Thu thập mực nước thời gian thực và cảnh báo qua web cho các tuyến đường trũng.",
      linkUrl: repoUrl,
      source: "MANUAL",
      competitionId: DEMO_IDS.competitions.startup,
      isPublic: true,
    },
  });
  await prisma.pblProject.upsert({
    where: { id: DEMO_IDS.pblProjects.p2 },
    update: {},
    create: {
      id: DEMO_IDS.pblProjects.p2,
      userId: primary.id,
      title: "Ứng dụng tối ưu hóa lộ trình thu gom rác đô thị",
      courseName: "PBL 3 · Công nghệ phần mềm",
      year: 2025,
      semester: "HK2",
      summary: "Đề xuất lộ trình thu gom tiết kiệm nhiên liệu dựa trên khung giờ cao điểm.",
      linkUrl: null,
      source: "MANUAL",
      competitionId: null,
      isPublic: false,
    },
  });

  const notifications = [
    {
      id: DEMO_IDS.notifications.n1,
      eventType: "RESULTS_PUBLISHED",
      title: "Đội Liên trường Xanh đạt Giải Nhất UDN Digital Impact 2026",
      body: "Kết quả vòng Chung kết đã được công bố. Xem chi tiết nhận xét hội đồng.",
      linkPath: `/teams/${DEMO_IDS.teams.teamC}/results`,
      readAt: null,
      createdAt: new Date(now.getTime() - 2 * HOUR_MS),
    },
    {
      id: DEMO_IDS.notifications.n2,
      eventType: "FEED_CONNECTION_REQUESTED",
      title: "Có yêu cầu kết nối mới từ Bảng tin ý tưởng",
      body: "Bí danh Trăng Ấm muốn mở kênh trao đổi 72 giờ trên bài đăng của bạn.",
      linkPath: "/connections",
      readAt: null,
      createdAt: new Date(now.getTime() - 30 * MIN_MS),
    },
    {
      id: DEMO_IDS.notifications.n3,
      eventType: "DROP_REMINDER",
      title: "Phiên ghép đội tiếp theo sắp mở đăng ký",
      body: "Đăng ký nhận định sớm cho UDN Startup & Innovation Challenge 2026.",
      linkPath: "/drop",
      readAt: new Date(now.getTime() - 1 * HOUR_MS),
      createdAt: new Date(now.getTime() - 12 * HOUR_MS),
    },
    {
      id: DEMO_IDS.notifications.n4,
      eventType: "SUBMISSION_DEADLINE",
      title: "Nhắc hạn nộp Vòng 1 · UDN Startup & Innovation Challenge 2026",
      body: "Hồ sơ của Đội Bách Việt AI đang ở bản nháp v2, nhớ chạy kiểm tra trước khi nộp.",
      linkPath: `/teams/${DEMO_IDS.teams.teamA}/submissions/${DEMO_IDS.rounds.startupR1}`,
      readAt: new Date(now.getTime() - 4 * HOUR_MS),
      createdAt: new Date(now.getTime() - 24 * HOUR_MS),
    },
  ] as const;

  for (const n of notifications) {
    await prisma.notification.upsert({
      where: { id: n.id },
      update: { title: n.title, body: n.body, linkPath: n.linkPath },
      create: {
        id: n.id,
        userId: primary.id,
        eventType: n.eventType,
        channel: "IN_APP",
        title: n.title,
        body: n.body,
        linkPath: n.linkPath,
        readAt: n.readAt,
        createdAt: n.createdAt,
      },
    });
  }

  const paths = [
    "/",
    "/feed",
    "/connections",
    "/competitions",
    `/competitions/${DEMO_COMPETITION_SLUGS.bkshark2027}`,
    `/competitions/${DEMO_COMPETITION_SLUGS.digitalImpact}/results`,
    "/teams",
    `/teams/join`,
    `/teams/${DEMO_IDS.teams.teamA}/submissions/${DEMO_IDS.rounds.startupR1}`,
    `/teams/${DEMO_IDS.teams.teamC}/results`,
    "/drop",
    `/saved-connections/${DEMO_IDS.savedConnections.recent}`,
    ...(liveRoomId ? [`/drop/rooms/${liveRoomId}`] : []),
    "/me",
    "/notifications",
  ];

  return {
    mode,
    actors: [
      {
        role: "primary",
        userId: primary.id,
        email: primary.email,
        fullName: primary.fullName,
        universityCode: primary.universityCode,
        source: primary.source,
      },
      {
        role: "partner",
        userId: partner.id,
        email: partner.email,
        fullName: partner.fullName,
        universityCode: partner.universityCode,
        source: partner.source,
      },
      {
        role: "extra",
        userId: extra.id,
        email: extra.email,
        fullName: extra.fullName,
        universityCode: extra.universityCode,
        source: extra.source,
      },
      {
        role: "fourth",
        userId: fourth.id,
        email: fourth.email,
        fullName: fourth.fullName,
        universityCode: fourth.universityCode,
        source: fourth.source,
      },
      {
        role: "teamBRecruiter",
        userId: teamBRecruiter.id,
        email: teamBRecruiter.email,
        fullName: teamBRecruiter.fullName,
        universityCode: teamBRecruiter.universityCode,
        source: teamBRecruiter.source,
      },
    ],
    verifiedUsers,
    inviteCodes: DEMO_INVITE_CODES,
    competitionSlugs: DEMO_COMPETITION_SLUGS,
    bksharkEveningSlots: bksharkEveningSlots.map((slot) => ({
      sessionId: slot.id,
      labelVn: slot.labelVn,
      startsAt: slot.startsAt.toISOString(),
    })),
    bksharkMorningSlots: bksharkMorningSlots.map((slot) => ({
      sessionId: slot.id,
      labelVn: slot.labelVn,
      startsAt: slot.startsAt.toISOString(),
    })),
    ids: {
      teamBksharkId: DEMO_IDS.teams.teamBkshark,
      teamAId: DEMO_IDS.teams.teamA,
      teamBId: DEMO_IDS.teams.teamB,
      teamCId: DEMO_IDS.teams.teamC,
      teamDId: DEMO_IDS.teams.teamD,
      startupRound1Id: DEMO_IDS.rounds.startupR1,
      upcomingDropSessionId: DEMO_IDS.dropSessions.upcoming,
      savedConnectionId: DEMO_IDS.savedConnections.recent,
      liveRoomId,
    },
    paths,
  };
}
