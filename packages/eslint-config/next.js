// Cấu hình ESLint cho apps/web: quy tắc Next.js (Core Web Vitals, a11y, hooks) + quy tắc chung.
import js from "@eslint/js";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import prettier from "eslint-config-prettier";
import turbo from "eslint-plugin-turbo";
import tseslint from "typescript-eslint";

import { ignores, plainJs, teamRules, typeAware } from "./base.js";
import { fileSize } from "./file-size.js";

// Definition of Done yêu cầu WCAG 2.2 AA: nâng mọi quy tắc jsx-a11y mà Next bật lên mức lỗi.
// Chỉ ghi mức độ nên ESLint giữ nguyên tùy chọn của từng quy tắc.
/** @type {import("eslint").Linter.Config} */
const a11yAsErrors = {
  name: "ud-nexus/a11y-errors",
  rules: Object.fromEntries(
    nextCoreWebVitals
      .flatMap((config) => Object.keys(config.rules ?? {}))
      .filter((rule) => rule.startsWith("jsx-a11y/"))
      .map((rule) => [rule, "error"]),
  ),
};

export default tseslint.config(
  ignores,
  js.configs.recommended,
  ...nextCoreWebVitals,
  ...tseslint.configs.recommendedTypeChecked,
  typeAware,
  turbo.configs["flat/recommended"],
  teamRules,
  fileSize,
  a11yAsErrors,
  plainJs,
  prettier,
);
