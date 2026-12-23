import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const WEB_ROOT = path.resolve(import.meta.dirname, "../..");
/** globals.css chỉ khai báo cỡ `touch` cho min-height và min-width; lớp khác Tailwind bỏ qua, không báo lỗi. */
const UNDEFINED_TOUCH_CLASS = /(?<![\w-])(?:size|w|h|max-w|max-h)-touch\b/;

describe("vùng bấm 44 px", () => {
  it("chỉ dùng lớp có thật: min-h-touch và min-w-touch", () => {
    const wrong = ["app", "components"].flatMap((folder) =>
      readdirSync(path.join(WEB_ROOT, folder), { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".tsx"))
        .filter((file) =>
          UNDEFINED_TOUCH_CLASS.test(readFileSync(path.join(WEB_ROOT, folder, file), "utf8")),
        )
        .map((file) => `${folder}/${file}`),
    );
    expect(wrong).toEqual([]);
  });
});
