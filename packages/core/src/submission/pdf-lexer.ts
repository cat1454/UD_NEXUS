const SPACE = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIMITERS = new Set([..."()<>[]{}/%"].map((char) => char.charCodeAt(0)));

const LF = 0x0a;
const CR = 0x0d;
const BACKSLASH = 0x5c;
const HASH = 0x23;

/** Tên dài hơn mức này không trùng tên nào cần kiểm; đặc tả PDF giới hạn 127 byte. */
const MAX_NAME_BYTES = 256;
const MAX_DEPTH = 512;

export interface LexedObject {
  /** Các tên thuộc `watched` có trong object, đã giải mã `#xx`. */
  readonly names: ReadonlySet<string>;
  /**
   * Số nguyên không âm đứng ngay sau một tên, ví dụ `/First 12`. Là `NaN` khi giá trị trỏ sang object
   * khác hoặc tên xuất hiện nhiều lần với giá trị khác nhau, vì mỗi trình đọc có thể hiểu một kiểu.
   */
  readonly numberAfter: ReadonlyMap<string, number>;
  readonly end: number;
  /** Vị trí dữ liệu khi object là một stream. */
  readonly streamStart?: number;
}

/**
 * Đọc một object bắt đầu tại `start`, bỏ qua chuỗi và chú thích. Trả `undefined` khi vượt `limit` byte
 * mà object chưa kết thúc, hoặc lồng quá sâu. Chỉ giữ tên thuộc `watched` để bộ nhớ không tăng theo tệp.
 * Với `single`, dừng ngay sau giá trị đầu tiên vì object trong object stream không có `endobj`.
 */
export function lexObject(
  data: Uint8Array,
  start: number,
  limit: number,
  watched: ReadonlySet<string>,
  options: { readonly single?: boolean } = {},
): LexedObject | undefined {
  const names = new Set<string>();
  const numberAfter = new Map<string, number>();
  const stop = Math.min(data.length, start + limit);
  /** `true` là từ điển, `false` là mảng. Chỉ đóng khi khớp loại để ngoặc lệch không cắt object sớm. */
  const open: boolean[] = [];
  let lastName: string | undefined;
  let numberedName: string | undefined;
  let at = start;
  const result = (end: number, streamStart?: number): LexedObject => ({
    names,
    numberAfter,
    end,
    streamStart,
  });

  while (at < stop) {
    const byte = data[at]!;
    if (SPACE.has(byte)) {
      at += 1;
      continue;
    }
    if (byte === 0x25) {
      at = skipComment(data, at, stop);
      continue;
    }

    if (byte === 0x2f) {
      const name = readName(data, at + 1, stop);
      const isWatched = watched.has(name.value);
      if (isWatched) names.add(name.value);
      lastName = isWatched ? name.value : undefined;
      numberedName = undefined;
      at = name.end;
      if (options.single && open.length === 0) return result(at);
      continue;
    }

    if (byte === 0x28) {
      at = skipString(data, at, stop);
    } else if (byte === 0x3c && data[at + 1] === 0x3c) {
      if (open.push(true) > MAX_DEPTH) return undefined;
      at += 2;
      lastName = undefined;
      continue;
    } else if (byte === 0x3c) {
      at = skipHexString(data, at, stop);
    } else if (byte === 0x3e && data[at + 1] === 0x3e) {
      if (open.at(-1) === true) open.pop();
      at += 2;
    } else if (byte === 0x5b) {
      if (open.push(false) > MAX_DEPTH) return undefined;
      at += 1;
      lastName = undefined;
      continue;
    } else if (byte === 0x5d) {
      if (open.at(-1) === false) open.pop();
      at += 1;
    } else if (DELIMITERS.has(byte)) {
      at += 1;
      continue;
    } else {
      const end = regularEnd(data, at, stop);
      if (open.length === 0 && !options.single) {
        if (isWord(data, at, end, "stream")) return result(end, streamDataStart(data, end));
        if (endsObject(data, at, end)) return result(end);
      }
      const number = readInteger(data, at, end);
      if (lastName !== undefined && number !== undefined) {
        const known = numberAfter.get(lastName);
        numberAfter.set(lastName, known === undefined || known === number ? number : Number.NaN);
        numberedName = lastName;
      } else if (numberedName !== undefined && number === undefined) {
        if (isWord(data, at, end, "R")) numberAfter.set(numberedName, Number.NaN);
        numberedName = undefined;
      }
      at = end;
    }
    lastName = undefined;
    if (options.single && open.length === 0) return result(at);
  }

  // Hết tệp giữa chừng vẫn trả những gì đã đọc, vì nhiều trình đọc PDF cũng mở object bị cắt cụt.
  return stop === data.length ? result(stop) : undefined;
}

function skipComment(data: Uint8Array, start: number, stop: number) {
  let at = start;
  while (at < stop && data[at] !== LF && data[at] !== CR) at += 1;
  return at;
}

function skipString(data: Uint8Array, start: number, stop: number) {
  let depth = 0;
  for (let at = start; at < stop; at += 1) {
    const byte = data[at];
    if (byte === BACKSLASH) at += 1;
    else if (byte === 0x28) depth += 1;
    else if (byte === 0x29) {
      depth -= 1;
      if (depth === 0) return at + 1;
    }
  }
  return stop;
}

function skipHexString(data: Uint8Array, start: number, stop: number) {
  let at = start + 1;
  while (at < stop && data[at] !== 0x3e) at += 1;
  return Math.min(at + 1, stop);
}

function regularEnd(data: Uint8Array, start: number, stop: number) {
  let at = start;
  while (at < stop && !SPACE.has(data[at]!) && !DELIMITERS.has(data[at]!)) at += 1;
  return at;
}

function readName(data: Uint8Array, start: number, stop: number) {
  const end = regularEnd(data, start, stop);
  if (end - start > MAX_NAME_BYTES) return { value: "", end };
  let value = "";
  for (let at = start; at < end; at += 1) {
    const escaped = data[at] === HASH && at + 2 < end ? hexByte(data, at + 1) : undefined;
    if (escaped !== undefined) {
      value += String.fromCharCode(escaped);
      at += 2;
      continue;
    }
    value += String.fromCharCode(data[at]!);
  }
  return { value, end };
}

function hexByte(data: Uint8Array, at: number) {
  const digits = String.fromCharCode(data[at]!, data[at + 1]!);
  return /^[\da-f]{2}$/i.test(digits) ? Number.parseInt(digits, 16) : undefined;
}

function readInteger(data: Uint8Array, start: number, end: number) {
  if (end - start > 10) return undefined;
  const word = String.fromCharCode(...data.subarray(start, end));
  return /^\+?\d+$/.test(word) ? Number(word) : undefined;
}

/** `endobj` có thể dính liền số của object sau; `obj` là object sau khi thiếu `endobj`. */
function endsObject(data: Uint8Array, start: number, end: number) {
  return (
    isWord(data, start, Math.min(end, start + 6), "endobj") ||
    isWord(data, start, end, "obj") ||
    isWord(data, start, end, "startxref")
  );
}

function isWord(data: Uint8Array, start: number, end: number, word: string) {
  if (end - start !== word.length) return false;
  for (let index = 0; index < word.length; index += 1) {
    if (data[start + index] !== word.charCodeAt(index)) return false;
  }
  return true;
}

function streamDataStart(data: Uint8Array, end: number) {
  let at = end;
  while (data[at] === 0x20) at += 1;
  if (data[at] === CR) at += 1;
  if (data[at] === LF) at += 1;
  return at;
}
