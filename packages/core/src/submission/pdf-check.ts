// Dùng node:zlib nên chỉ chạy ở máy chủ: import qua "@ud-nexus/core/pdf", không gộp vào index.
import { inflate } from "node:zlib";
import { promisify } from "node:util";

import { lexObject, type LexedObject } from "./pdf-lexer";

const inflateAsync = promisify(inflate);

/** Tổng số byte được đọc cú pháp, tính cả phần giải nén. Chặn PDF nhỏ nhưng phình to khi mở. */
const MAX_WORK_BYTES = 96 * 1024 * 1024;
const MAX_INFLATED_BYTES = 16 * 1024 * 1024;
/** Chi phí cố định cho mỗi object, để tệp có hàng triệu object rỗng cũng chạm giới hạn. */
const OBJECT_WORK_BYTES = 64;
const INFLATE_WORK_BYTES = 4 * 1024;
const MAX_STREAM_HEADER_BYTES = 2 * 1024 * 1024;
const YIELD_EVERY_BYTES = 1024 * 1024;

/** Tên trong PDF cho phép chạy mã, mở chương trình, mở tệp khác, gửi dữ liệu hoặc mang tệp bên trong. */
const ACTIVE_CONTENT_NAMES: ReadonlySet<string> = new Set([
  "JavaScript",
  "JS",
  "Launch",
  "EmbeddedFile",
  "EmbeddedFiles",
  "GoToE",
  "GoToR",
  "ImportData",
  "SubmitForm",
  "RichMedia",
  "Rendition",
  "Movie",
  "Sound",
  "XFA",
]);

/** Object stream chỉ được dùng Flate một lớp. Bộ lọc khác gần như không gặp và dễ dùng để che nội dung. */
const OTHER_FILTER_NAMES = [
  "ASCIIHexDecode",
  "AHx",
  "ASCII85Decode",
  "A85",
  "LZWDecode",
  "LZW",
  "RunLengthDecode",
  "RL",
  "Crypt",
] as const;

const WATCHED_NAMES: ReadonlySet<string> = new Set([
  ...ACTIVE_CONTENT_NAMES,
  ...OTHER_FILTER_NAMES,
  "Catalog",
  "DecodeParms",
  "DP",
  "Encrypt",
  "F",
  "Filter",
  "First",
  "Fl",
  "FlateDecode",
  "N",
  "ObjStm",
  "Pages",
  "Predictor",
]);

export type PdfRejection = "ACTIVE_CONTENT" | "ENCRYPTED" | "UNREADABLE";
export type PdfInspection =
  { readonly ok: true } | { readonly ok: false; readonly reason: PdfRejection };

class PdfRejected extends Error {
  constructor(readonly reason: PdfRejection) {
    super(reason);
  }
}

/**
 * Từ chối PDF có nội dung chạy được, bị mã hóa hoặc không đọc được cấu trúc.
 *
 * Đọc từ mọi vị trí có từ khóa `obj` thay vì tin bảng xref, vì trình đọc PDF có thể nhảy tới object
 * nằm trong chú thích, chuỗi hay stream. Không dựng cây object nên bộ nhớ không tăng theo số object.
 */
export async function inspectPdf(bytes: Uint8Array): Promise<PdfInspection> {
  try {
    await inspect(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    return { ok: true };
  } catch (error) {
    if (error instanceof PdfRejected) return { ok: false, reason: error.reason };
    throw error;
  }
}

async function inspect(file: Buffer) {
  const budget = createBudget();
  const seen = { catalog: false, pages: false };

  const check = (object: LexedObject) => {
    if (object.names.has("Encrypt")) throw new PdfRejected("ENCRYPTED");
    for (const name of object.names) {
      if (ACTIVE_CONTENT_NAMES.has(name)) throw new PdfRejected("ACTIVE_CONTENT");
    }
    if (object.names.has("Catalog")) seen.catalog = true;
    if (object.names.has("Pages")) seen.pages = true;
  };

  for (const start of objectStarts(file)) {
    const object = lexObject(file, start, budget.remaining(), WATCHED_NAMES);
    if (!object) throw new PdfRejected("UNREADABLE");
    await budget.spend(object.end - start + OBJECT_WORK_BYTES);
    check(object);
    if (object.streamStart === undefined || !isObjectStream(object)) continue;

    const content = await readObjectStream(file.subarray(object.streamStart), object);
    const inflatedBytes = object.names.has("Filter") || object.names.has("F") ? content.length : 0;
    await budget.spend(inflatedBytes + INFLATE_WORK_BYTES);
    for (const offset of embeddedOffsets(content, object)) {
      const embedded = lexObject(content, offset, budget.remaining(), WATCHED_NAMES, {
        single: true,
      });
      if (!embedded) throw new PdfRejected("UNREADABLE");
      await budget.spend(embedded.end - offset + OBJECT_WORK_BYTES);
      check(embedded);
    }
  }

  if (!seen.catalog || !seen.pages) throw new PdfRejected("UNREADABLE");
}

function createBudget() {
  let left = MAX_WORK_BYTES;
  let sinceYield = 0;
  return {
    remaining: () => left,
    async spend(amount: number) {
      left -= amount;
      if (left <= 0) throw new PdfRejected("UNREADABLE");
      sinceYield += amount;
      if (sinceYield < YIELD_EVERY_BYTES) return;
      sinceYield = 0;
      // Nhường vòng lặp sự kiện để tệp lớn không giữ các yêu cầu khác.
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

function* objectStarts(file: Buffer) {
  for (const keyword of ["obj", "trailer"]) {
    for (
      let at = file.indexOf(keyword, 0, "latin1");
      at !== -1;
      at = file.indexOf(keyword, at + keyword.length, "latin1")
    ) {
      if (keyword === "trailer" || followsObjectNumber(file, at)) yield at + keyword.length;
    }
  }
}

/** `5 0 obj`, kể cả khi thiếu khoảng trắng hoặc chen chú thích giữa số và từ khóa. */
function followsObjectNumber(file: Buffer, at: number) {
  let index = at - 1;
  let crossedLine = false;
  while (index >= 0 && isSpace(file[index]!)) {
    if (file[index] === 0x0a || file[index] === 0x0d) crossedLine = true;
    index -= 1;
  }
  if (index < 0) return false;
  if (isDigit(file[index]!)) return true;
  if (!crossedLine) return false;
  while (index >= 0 && file[index] !== 0x0a && file[index] !== 0x0d) {
    if (file[index] === 0x25) return true;
    index -= 1;
  }
  return false;
}

/** Trình đọc nhận object stream qua bảng xref, nên dấu hiệu là `/N` cùng `/First` dù thiếu `/Type`. */
function isObjectStream({ names }: LexedObject) {
  return names.has("ObjStm") || (names.has("N") && names.has("First"));
}

async function readObjectStream(data: Buffer, { names, numberAfter }: LexedObject) {
  // Không cắt theo `endstream`: chuỗi đó có thể nằm sẵn trong nội dung để giấu phần phía sau.
  if (!names.has("Filter") && !names.has("F")) return data;
  const isPlainFlate =
    (names.has("FlateDecode") || names.has("Fl")) &&
    !OTHER_FILTER_NAMES.some((name) => names.has(name)) &&
    !["Filter", "F", "DecodeParms", "DP"].some((name) => numberAfter.has(name)) &&
    (numberAfter.get("Predictor") ?? 1) === 1;
  if (!isPlainFlate) throw new PdfRejected("UNREADABLE");
  try {
    return await inflateAsync(data, { maxOutputLength: MAX_INFLATED_BYTES });
  } catch {
    throw new PdfRejected("UNREADABLE");
  }
}

/** Phần đầu object stream là các cặp `số object, vị trí`; vị trí tính từ `/First`. */
function embeddedOffsets(content: Buffer, { numberAfter }: LexedObject) {
  const first = numberAfter.get("First") ?? Number.NaN;
  const count = numberAfter.get("N") ?? Number.NaN;
  if (!(first <= Math.min(content.length, MAX_STREAM_HEADER_BYTES)) || Number.isNaN(count)) {
    throw new PdfRejected("UNREADABLE");
  }
  const header = content.toString("latin1", 0, first);
  // Chỉ nhận số và khoảng trắng: nội dung khác ở đây làm mỗi trình đọc hiểu vị trí một kiểu.
  if (!/^[\d\s\0]*$/.test(header)) throw new PdfRejected("UNREADABLE");
  const numbers = header.split(/[\s\0]+/).filter(Boolean);
  if (numbers.length < count * 2) throw new PdfRejected("UNREADABLE");
  return numbers.filter((_, index) => index % 2 === 1).map((offset) => first + Number(offset));
}

function isSpace(byte: number) {
  return byte === 0x20 || (byte >= 0x09 && byte <= 0x0d && byte !== 0x0b) || byte === 0;
}

function isDigit(byte: number) {
  return byte >= 0x30 && byte <= 0x39;
}
