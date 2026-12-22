// Cấu hình ESLint gốc cho mọi gói TypeScript của UD_NEXUS (flat config, ESLint 9).
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import turbo from "eslint-plugin-turbo";
import tseslint from "typescript-eslint";

import { fileSize } from "./file-size.js";

/**
 * Thư mục sinh tự động, không lint.
 * @type {import("eslint").Linter.Config}
 */
export const ignores = {
  name: "ud-nexus/ignores",
  ignores: ["**/dist/**", "**/.next/**", "**/.turbo/**", "**/coverage/**", "**/src/generated/**"],
};

/**
 * Quy tắc riêng của nhóm, áp dụng sau các bộ khuyến nghị.
 * @type {import("eslint").Linter.Config}
 */
export const teamRules = {
  name: "ud-nexus/team-rules",
  rules: {
    // Definition of Done: không để console.log gỡ lỗi; log có cấu trúc thêm ở T-082.
    "no-console": ["error", { allow: ["info", "warn", "error"] }],
    eqeqeq: ["error", "always"],
    "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
    "@typescript-eslint/no-unused-vars": [
      "error",
      { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
    ],
    // Promise bị bỏ quên làm mất lỗi ở Realtime/Worker: bắt buộc await hoặc void.
    "@typescript-eslint/no-floating-promises": "error",
    "@typescript-eslint/no-misused-promises": "error",
  },
};

/**
 * Bật kiểm tra theo kiểu (type-aware) bằng project service của typescript-eslint.
 * @type {import("eslint").Linter.Config}
 */
export const typeAware = {
  name: "ud-nexus/type-aware",
  languageOptions: {
    parserOptions: {
      projectService: true,
    },
  },
};

/** Tệp cấu hình JS (eslint.config.js…) không nằm trong tsconfig nên tắt kiểm tra theo kiểu. */
export const plainJs = {
  ...tseslint.configs.disableTypeChecked,
  name: "ud-nexus/plain-js",
  files: ["**/*.{js,mjs,cjs}"],
};

export default tseslint.config(
  ignores,
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  typeAware,
  turbo.configs["flat/recommended"],
  teamRules,
  fileSize,
  plainJs,
  prettier,
);
