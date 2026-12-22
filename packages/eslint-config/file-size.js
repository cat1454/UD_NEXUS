// Trần số dòng cho mỗi tệp mã, để tệp mới không phình ra quá một trách nhiệm.
// Test, dữ liệu mẫu và mã hỗ trợ test không tính.

export const MAX_FILE_LINES = 800;

/** @type {import("eslint").Linter.Config} */
export const fileSize = {
  name: "ud-nexus/file-size",
  files: ["**/*.{ts,tsx}"],
  ignores: ["**/*.{test,spec}.{ts,tsx}", "**/e2e/**", "**/testing/**", "**/seed/**"],
  rules: { "max-lines": ["error", { max: MAX_FILE_LINES }] },
};

/**
 * Bỏ trần cho các tệp đã dài từ trước khi có quy tắc. Tách xong tệp nào thì xóa khỏi danh sách.
 * @param {string[]} files
 * @returns {import("eslint").Linter.Config}
 */
export function allowLongFiles(files) {
  return { name: "ud-nexus/long-files", files, rules: { "max-lines": "off" } };
}
