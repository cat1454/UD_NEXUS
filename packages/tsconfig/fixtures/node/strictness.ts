// Tệp mẫu chứng minh preset node.json vẫn bật các kiểm tra nghiêm ngặt.
// Nếu ai đó nới lỏng preset, các dòng @ts-expect-error bên dưới trở thành thừa và typecheck sẽ lỗi.
import { createServer } from "node:http";

export const server = createServer();

const scores: number[] = [];
// @ts-expect-error noUncheckedIndexedAccess: phần tử mảng có thể là undefined
export const first: number = scores[0];

// @ts-expect-error strict (noImplicitAny): tham số thiếu kiểu
export function double(value) {
  return value * 2;
}

export function label(status: "OPEN" | "CLOSED"): string {
  switch (status) {
    case "OPEN":
      return "Đang mở";
    case "CLOSED":
      return "Đã đóng";
  }
}

// Bundler resolution + verbatimModuleSyntax: import kiểu phải ghi rõ `type`.
export type { IncomingMessage } from "node:http";
