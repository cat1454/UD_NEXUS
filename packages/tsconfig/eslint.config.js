// Lint các tệp mẫu (fixtures) dùng để kiểm tra preset TypeScript.
import config from "@ud-nexus/eslint-config/node";

export default [
  ...config,
  {
    name: "ud-nexus/tsconfig-fixtures",
    files: ["fixtures/**"],
    rules: {
      // Tệp mẫu cố ý chứa lỗi kiểu (đánh dấu @ts-expect-error) để chứng minh preset đủ nghiêm.
      "@typescript-eslint/ban-ts-comment": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
    },
  },
];
