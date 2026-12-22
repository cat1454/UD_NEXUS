import assert from "node:assert/strict";
import { test } from "node:test";

import { Linter } from "eslint";

import { allowLongFiles, fileSize, MAX_FILE_LINES } from "./file-size.js";

/**
 * @param {string} filename
 * @param {number} lines
 * @param {import("eslint").Linter.Config[]} extra
 */
function isTooLong(filename, lines, extra = []) {
  const code = Array.from({ length: lines }, () => ";").join("\n");
  const messages = new Linter().verify(code, [fileSize, ...extra], { filename });
  return messages.some((message) => message.ruleId === "max-lines");
}

test("chặn tệp mã vượt trần, cho phép đúng bằng trần", () => {
  assert.equal(isTooLong("lib/teams/handlers.ts", MAX_FILE_LINES), false);
  assert.equal(isTooLong("lib/teams/handlers.ts", MAX_FILE_LINES + 1), true);
});

test("không tính test, E2E, dữ liệu mẫu và tệp trong danh sách ngoại lệ", () => {
  for (const file of ["lib/a.test.ts", "e2e/a.spec.ts", "src/seed/units.ts", "src/testing/a.ts"]) {
    assert.equal(isTooLong(file, MAX_FILE_LINES + 1), false, file);
  }
  const exceptions = [allowLongFiles(["lib/old.ts"])];
  assert.equal(isTooLong("lib/old.ts", MAX_FILE_LINES + 1, exceptions), false);
  assert.equal(isTooLong("lib/new.ts", MAX_FILE_LINES + 1, exceptions), true);
});
