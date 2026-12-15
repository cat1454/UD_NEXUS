// Cổng lọc nhận định theo quy tắc, không dùng AI (QT4, N01, ADR-05). Chạy khi gửi (API-46) và khi sửa (API-47);
// kết quả lưu vào drop_registrations.filter_status và reject_reason để người dùng xem và sửa.

import { z } from "zod";

import { BANNED_ACCENTED_TERMS, BANNED_FOLDED_TERMS } from "./banned-terms";
import { detectPersonalInfo, type PersonalInfoMatch } from "./personal-info";
import { codePointLength, foldForComparison, normalizeStatement, words } from "./text";

export const STATEMENT_MIN_LENGTH = 40;
export const STATEMENT_MAX_LENGTH = 250;

/** Thứ tự cố định của mã lý do; cũng là tập giá trị CHECK của drop_registrations.reject_reason. */
export const DROP_FILTER_REASONS = [
  "TOO_SHORT",
  "DUPLICATE",
  "COPIED_PROMPT",
  "INAPPROPRIATE",
  "PERSONAL_INFO",
] as const;
export type DropFilterReason = (typeof DROP_FILTER_REASONS)[number];

/** Một ký tự (không phải khoảng trắng) lặp liền nhau từ chừng này lần là nội dung độn. */
const REPEATED_CHAR_RUN = 10;
/** Chỉ xét tỉ lệ từ khác nhau khi đủ số từ, tránh phạt câu ngắn. */
/** Cụm 2–4 ký tự lặp liền nhau từ 5 lần ("hahahahaha", "abab…"); "hahahaha" (4 lần) vẫn hợp lệ. */
const REPEATED_CHUNK = /(\S{2,4})\1{4,}/u;
/** Nhận định đủ dài mà chưa tới chừng này từ khác nhau là chuỗi vô nghĩa, không phải một ý. */
const MIN_DISTINCT_WORDS = 3;
const REPETITION_MIN_WORDS = 8;
const REPETITION_MAX_DISTINCT_RATIO = 0.35;
/** Tỉ lệ cụm 3 từ của nhận định có trong đề bài từ mức này trở lên là chép đề. */
const COPIED_SHINGLE_RATIO = 0.8;

/**
 * Lược đồ ô nhận định ở API-46/API-47: chuẩn hóa rồi chặn quá 250 ký tự (code point, khớp CHECK của CSDL).
 * Nhận định ngắn không lỗi ở đây: vẫn lưu với lý do TOO_SHORT để người dùng sửa (QT4).
 */
export const dropStatementSchema = z
  .string()
  .transform(normalizeStatement)
  .refine((s) => codePointLength(s) <= STATEMENT_MAX_LENGTH, {
    message: `Nhận định tối đa ${STATEMENT_MAX_LENGTH} ký tự.`,
  });

export interface StatementFilterInput {
  readonly statement: string;
  /** drop_sessions.prompt_snapshot. */
  readonly promptSnapshot: string;
  /** Nhận định của các đăng ký khác trong cùng phiên, không gồm bản của chính người gửi. */
  readonly otherStatements?: readonly string[];
}

export interface StatementFilterResult {
  readonly status: "ACCEPTED" | "REJECTED";
  /** Rỗng khi ACCEPTED; không trùng lặp, theo thứ tự DROP_FILTER_REASONS. */
  readonly reasons: readonly DropFilterReason[];
  /** Nhận định đã chuẩn hóa, dạng cần lưu. */
  readonly statement: string;
  /** Đoạn chứa thông tin định danh, theo vị trí trên `statement` đã chuẩn hóa. */
  readonly personalInfo: readonly PersonalInfoMatch[];
}

/** Chạy mọi quy tắc và trả đủ các lý do vi phạm để người dùng sửa một lần. */
export function filterStatement(input: StatementFilterInput): StatementFilterResult {
  const statement = normalizeStatement(input.statement);
  const folded = foldForComparison(statement);
  const personalInfo = detectPersonalInfo(statement);

  const failed = new Set<DropFilterReason>();
  if (codePointLength(statement) < STATEMENT_MIN_LENGTH) failed.add("TOO_SHORT");
  if (isRepetitive(statement, folded) || duplicatesOther(folded, input.otherStatements ?? [])) {
    failed.add("DUPLICATE");
  }
  if (copiesPrompt(folded, foldForComparison(input.promptSnapshot))) failed.add("COPIED_PROMPT");
  if (containsBannedTerm(statement)) failed.add("INAPPROPRIATE");
  if (personalInfo.length > 0) failed.add("PERSONAL_INFO");

  const reasons = DROP_FILTER_REASONS.filter((r) => failed.has(r));
  return {
    status: reasons.length === 0 ? "ACCEPTED" : "REJECTED",
    reasons,
    statement,
    personalInfo,
  };
}

function isRepetitive(statement: string, folded: string): boolean {
  if (new RegExp(`(\\S)\\1{${REPEATED_CHAR_RUN - 1},}`, "u").test(statement)) return true;
  if (REPEATED_CHUNK.test(statement)) return true;
  const tokens = words(folded);
  const distinct = new Set(tokens).size;
  // Câu ngắn đã bị TOO_SHORT, không phạt thêm.
  if (codePointLength(statement) >= STATEMENT_MIN_LENGTH && distinct < MIN_DISTINCT_WORDS)
    return true;
  if (tokens.length < REPETITION_MIN_WORDS) return false;
  return distinct / tokens.length < REPETITION_MAX_DISTINCT_RATIO;
}

function duplicatesOther(folded: string, others: readonly string[]): boolean {
  if (folded === "") return false;
  return others.some((other) => foldForComparison(other) === folded);
}

function shingles(tokens: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + 3 <= tokens.length; i++) out.add(tokens.slice(i, i + 3).join(" "));
  return out;
}

function copiesPrompt(folded: string, foldedPrompt: string): boolean {
  if (folded === "" || foldedPrompt === "") return false;
  if (` ${foldedPrompt} `.includes(` ${folded} `)) return true;
  const own = shingles(words(folded));
  if (own.size === 0) return false;
  const prompt = shingles(words(foldedPrompt));
  let copied = 0;
  for (const s of own) if (prompt.has(s)) copied++;
  return copied / own.size >= COPIED_SHINGLE_RATIO;
}

/** Hai cách tách từ: theo dấu câu, và theo khoảng trắng rồi bỏ dấu câu chèn giữa chữ ("đ.ị.t"). */
function tokenizations(text: string): string[][] {
  return [
    words(text),
    text
      .split(" ")
      .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
      .filter(Boolean),
  ];
}

function containsPhrase(
  tokens: readonly string[],
  phrases: ReadonlySet<string>,
  maxLen: number,
): boolean {
  for (let i = 0; i < tokens.length; i++) {
    for (let n = 1; n <= maxLen && i + n <= tokens.length; n++) {
      if (phrases.has(tokens.slice(i, i + n).join(" "))) return true;
    }
  }
  return false;
}

const ACCENTED = new Set(BANNED_ACCENTED_TERMS);
const FOLDED = new Set(BANNED_FOLDED_TERMS);
const MAX_PHRASE_WORDS = Math.max(...[...ACCENTED, ...FOLDED].map((t) => t.split(" ").length));

/** Ngôn từ cấm của Cổng lọc; tin nhắn trong phòng dùng cùng danh sách (CONTENT_FILTERED). */
export function containsBannedTerm(statement: string): boolean {
  return tokenizations(statement.toLowerCase()).some(
    (tokens) =>
      containsPhrase(tokens, ACCENTED, MAX_PHRASE_WORDS) ||
      containsPhrase(tokens.map(foldForComparison), FOLDED, MAX_PHRASE_WORDS),
  );
}
