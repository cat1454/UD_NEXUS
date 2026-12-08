// Cấu hình ESLint cho tiến trình Node (realtime, worker) và gói dùng chung (core, db).
import globals from "globals";
import tseslint from "typescript-eslint";

import base from "./base.js";

export default tseslint.config(...base, {
  name: "ud-nexus/node",
  languageOptions: {
    globals: globals.node,
  },
});
