// Phát hiện thông tin định danh trong văn bản ẩn danh: SĐT, email, liên kết, tên tài khoản (QT5, T-036).
// Dùng chung cho Cổng lọc nhận định và về sau cho lọc tin nhắn (CONTENT_FILTERED).

import { toDetectionView } from "./text";

export type PersonalInfoKind = "PHONE" | "EMAIL" | "LINK" | "HANDLE";

export interface PersonalInfoMatch {
  readonly kind: PersonalInfoKind;
  /** Vị trí theo chỉ số chuỗi JS trên văn bản đầu vào, để giao diện đánh dấu đúng đoạn. */
  readonly start: number;
  readonly end: number;
}

// SĐT Việt Nam: 0 hoặc (+)84 rồi 9 chữ số (di động) hoặc 10 chữ số (cố định), cho phép khoảng trắng,
// chấm, gạch giữa các số. Không dính chữ số khác ở hai đầu để không bắt một phần của dãy số dài.
// Ngoặc quanh mã ("(+84) 905…", "(028) 3822…") được coi như khoảng trắng, nên giữa hai số có thể có 2 khoảng trắng.
const PHONE_START = /(?<![\d+])(?:\+\s?84|84|0)/gu;
// Thử độ dài ngắn trước: "0905123456 7" là SĐT di động rồi một số lẻ, không phải một số 11 chữ số.
const PHONE_BODIES = [9, 10].map(
  (digits) =>
    new RegExp(String.raw`(?:\+\s?84|84|0)(?:(?:\s{1,2}|[.-])?\d){${digits}}(?!\d)`, "uy"),
);
const PHONE_PREFIX_84 = /^(?:\+\s?84|84)(?:\s{1,2}|[.-])?/u;
const PHONE_SEPARATOR = /\s+|[.-]/gu;
/** Kiểu viết tách cặp ("09 05 12 34 56"): cặp đầu phải là mã mạng di động để không bắt dãy số thường. */
const MOBILE_FIRST_PAIR = /^0[35789]$/u;
/** Nhóm đầu của số bắt đầu bằng 0 gồm 0 và mã mạng hoặc mã vùng nên dài từ 3 số ("090", "028"). */
const LEADING_ZERO_MIN_GROUP = 3;

/**
 * Loại ngày giờ và số phiên bản có cùng số chữ số ("05-12-2024 09:00", "v0.12.345.6789"):
 * SĐT viết bằng một loại dấu tách (mọi khoảng trắng tính là một loại), nhóm đầu ≥ 3 số với số bắt đầu
 * bằng 0, tách rời từng chữ số ("0 9 0 1 …"), hoặc tách cặp 2 số mở đầu bằng mã mạng di động.
 * Đánh đổi: dãy 5 cặp số như "08 09 10 07 06" bị coi là SĐT. Chồng lấn giữa các ứng viên do bước gộp xử lý.
 */
function isPlausiblePhone(raw: string): boolean {
  const has84 = PHONE_PREFIX_84.test(raw);
  const body = raw.replace(PHONE_PREFIX_84, "");
  const separators = new Set(body.match(PHONE_SEPARATOR)?.map((s) => (/\s/u.test(s) ? " " : s)));
  if (separators.size > 1) return false;

  const groups = body.split(PHONE_SEPARATOR);
  if (groups.every((g) => g.length === 1)) return true;
  if (groups.every((g) => g.length === 2) && MOBILE_FIRST_PAIR.test(groups[0] ?? "")) return true;
  return has84 || (groups[0]?.length ?? 0) >= LEADING_ZERO_MIN_GROUP;
}

function collectPhones(view: string): PersonalInfoMatch[] {
  const unbracketed = view.replace(/[()]/gu, " ");
  const found: PersonalInfoMatch[] = [];
  for (const start of unbracketed.matchAll(PHONE_START)) {
    for (const body of PHONE_BODIES) {
      body.lastIndex = start.index;
      const m = body.exec(unbracketed);
      if (m && isPlausiblePhone(m[0])) {
        // Đánh dấu cả ngoặc mở trước mã: "(+84) 905…" thay vì "+84) 905…".
        const from = view[m.index - 1] === "(" ? m.index - 1 : m.index;
        found.push({ kind: "PHONE", start: from, end: m.index + m[0].length });
        break;
      }
    }
  }
  return found;
}

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[a-z]{2,}/giu;

/** Tên miền cấp cao chắc chắn là liên kết, bắt cả khi đứng trần ("abc.vn"). */
const STRONG_TLDS = ["com", "vn", "net", "org", "edu", "info", "xyz", "site", "online"];
/**
 * Tên miền cấp cao trùng tên công nghệ ("Spring.io", "Expo.dev", "Vercel.app") hoặc dễ trùng chữ viết
 * thiếu khoảng trắng ("kỳ.Co gắng"): chỉ bắt khi có đường dẫn ("zalo.me/0901…", "bit.ly/abc", "youtu.be/…",
 * "forms.gle/…", "lnkd.in/…").
 */
const WEAK_TLDS = ["me", "io", "co", "dev", "app", "tv", "ly", "gg", "link", "be", "in", "gle"];
// Nhãn tên miền chỉ gồm ASCII để chữ tiếng Việt dính dấu chấm không bị coi là tên miền.
const LABEL = "[a-z0-9-]+";
const TLD_END = String.raw`(?![\p{L}\p{N}-])`;
const LINK = new RegExp(
  String.raw`(?:https?:\/\/|www\.)\S+` +
    String.raw`|(?<![\p{L}\p{N}@.-])${LABEL}(?:\.${LABEL})*\.` +
    String.raw`(?:(?:${STRONG_TLDS.join("|")})${TLD_END}(?:\/\S*)?|(?:${WEAK_TLDS.join("|")})${TLD_END}\/\S*)`,
  "giu",
);
/** Tên công nghệ có dạng tên miền, không phải liên kết. */
const LINK_ALLOWLIST = new Set(["asp.net", "ado.net", "vb.net", "dot.net", "java.net"]);

const HANDLE = /(?<![\p{L}\p{N}._%+-])@[\p{L}\p{N}._]{3,}/gu;

function collect(text: string, pattern: RegExp, kind: PersonalInfoKind): PersonalInfoMatch[] {
  return [...text.matchAll(pattern)].map((m) => ({
    kind,
    start: m.index,
    end: m.index + m[0].length,
  }));
}

function overlaps(a: PersonalInfoMatch, b: PersonalInfoMatch): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * Liệt kê đoạn chứa thông tin định danh, sắp theo vị trí, không chồng lấn
 * (email thắng liên kết, liên kết thắng SĐT và tên tài khoản nằm trong nó). Chữ và số toàn khổ được tính như ASCII.
 */
export function detectPersonalInfo(text: string): PersonalInfoMatch[] {
  const view = toDetectionView(text);
  const links = collect(view, LINK, "LINK").filter(
    (m) => !LINK_ALLOWLIST.has(view.slice(m.start, m.end).toLowerCase()),
  );
  const ordered = [
    ...collect(view, EMAIL, "EMAIL"),
    ...links,
    ...collectPhones(view),
    ...collect(view, HANDLE, "HANDLE"),
  ];

  const kept: PersonalInfoMatch[] = [];
  for (const match of ordered) {
    if (!kept.some((k) => overlaps(k, match))) kept.push(match);
  }
  return kept.sort((a, b) => a.start - b.start);
}
