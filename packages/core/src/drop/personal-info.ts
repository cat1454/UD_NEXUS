// Phát hiện thông tin định danh trong văn bản ẩn danh: SĐT, email, liên kết, tên tài khoản (QT5, T-036).
// Dùng chung cho Cổng lọc nhận định và về sau cho lọc tin nhắn (CONTENT_FILTERED).

export type PersonalInfoKind = "PHONE" | "EMAIL" | "LINK" | "HANDLE";

export interface PersonalInfoMatch {
  readonly kind: PersonalInfoKind;
  /** Vị trí theo chỉ số chuỗi JS trên văn bản đầu vào, để giao diện đánh dấu đúng đoạn. */
  readonly start: number;
  readonly end: number;
}

// SĐT Việt Nam: 0 hoặc (+)84 rồi 9–10 chữ số (di động 10 số, cố định 11 số), cho phép khoảng trắng, chấm, gạch giữa các số.
// Không dính chữ số khác ở hai đầu để không bắt nhầm một phần của dãy số dài.
const PHONE = /(?<![\d+])(?:\+\s?84|84|0)(?:[\s.-]?\d){8,9}\d(?!\d)/gu;

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[a-z]{2,}/giu;

// Tên miền cấp cao hay gặp; giữ danh sách hẹp để không bắt nhầm "Node.js", "v.v.".
const TLDS = [
  "com",
  "vn",
  "net",
  "org",
  "io",
  "me",
  "edu",
  "info",
  "xyz",
  "co",
  "app",
  "dev",
  "link",
  "site",
  "online",
  "ly",
  "gg",
  "tv",
];
const LINK = new RegExp(
  String.raw`(?:https?:\/\/|www\.)[^\s]+|(?<![\p{L}\p{N}@.-])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:${TLDS.join("|")})(?![\p{L}\p{N}-])(?:\/[^\s]*)?`,
  "giu",
);
/** Tên công nghệ có dạng tên miền, không phải liên kết. */
const LINK_ALLOWLIST = new Set(["asp.net", "ado.net", "vb.net", "dot.net", "socket.io"]);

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
 * (email thắng liên kết và tên tài khoản nằm trong nó).
 */
export function detectPersonalInfo(text: string): PersonalInfoMatch[] {
  const emails = collect(text, EMAIL, "EMAIL");
  const links = collect(text, LINK, "LINK").filter(
    (m) => !LINK_ALLOWLIST.has(text.slice(m.start, m.end).toLowerCase()),
  );
  const ordered = [
    ...emails,
    ...collect(text, PHONE, "PHONE"),
    ...links,
    ...collect(text, HANDLE, "HANDLE"),
  ];

  const kept: PersonalInfoMatch[] = [];
  for (const match of ordered) {
    if (!kept.some((k) => overlaps(k, match))) kept.push(match);
  }
  return kept.sort((a, b) => a.start - b.start);
}
