// Ranh giới giữa các app và package (mục 6 của AGENTS.md), kiểm tra bằng luật có sẵn no-restricted-imports.
// Flat config lấy khai báo sau cùng của một luật cho mỗi tệp, nên cấu hình hẹp hơn phải chứa lại mọi mẫu chặn
// của cấu hình rộng hơn.

/** @typedef {"web" | "realtime" | "worker"} AppName */
/** @typedef {{ regex: string, message: string }} RestrictedPattern */

/** @type {readonly AppName[]} */
const APP_NAMES = ["web", "realtime", "worker"];

/** @type {RestrictedPattern} */
const DATABASE_ACCESS = {
  regex: "^(@ud-nexus/db|@prisma/)",
  message: "route.ts chỉ nối endpoint với handler. Đặt truy cập CSDL trong lib/<tính năng>.",
};

/** @type {RestrictedPattern} */
const COMPONENTS = {
  regex: "^(@/components(/|$)|(\\.\\./)+components/)",
  message: "components gọi lib, lib không gọi ngược lại. Đặt kiểu và hàm dùng chung trong lib.",
};

/** @type {RestrictedPattern} */
const FRAMEWORK_OR_WORKSPACE = {
  regex:
    "^((next|react|react-dom|socket\\.io|bullmq|ioredis)(/|$)|@prisma/|@ud-nexus/|(\\.\\./)+apps/)",
  message:
    "packages/core chỉ chứa hàm thuần. Nhận dữ liệu qua tham số, để app hoặc package khác gọi vào.",
};

/**
 * @param {AppName} app
 * @returns {RestrictedPattern}
 */
function otherApps(app) {
  const others = APP_NAMES.filter((name) => name !== app).join("|");
  return {
    regex: `^(@ud-nexus/(${others})(/|$)|(\\.\\./)+(apps/)?(${others})/)`,
    message:
      "App không import nhau. Đặt hàm nghiệp vụ thuần ở packages/core, truy cập CSDL ở packages/db.",
  };
}

/**
 * @param {string} name
 * @param {string[]} files
 * @param {RestrictedPattern[]} patterns
 * @returns {import("eslint").Linter.Config}
 */
function restrictImports(name, files, patterns) {
  return {
    name: `ud-nexus/${name}`,
    files,
    rules: { "no-restricted-imports": ["error", { patterns }] },
  };
}

/**
 * Chặn app import app khác; riêng Web còn chặn route API gọi thẳng CSDL và lib gọi ngược components.
 * @param {AppName} app
 * @returns {import("eslint").Linter.Config[]}
 */
export function appBoundaries(app) {
  const isolation = restrictImports("app-boundaries", ["**/*.{ts,tsx}"], [otherApps(app)]);
  if (app !== "web") return [isolation];
  return [
    isolation,
    restrictImports("route-boundaries", ["app/api/**/route.ts"], [otherApps(app), DATABASE_ACCESS]),
    {
      ...restrictImports("lib-boundaries", ["lib/**/*.{ts,tsx}"], [otherApps(app), COMPONENTS]),
      // Test được phép đối chiếu dữ liệu của lib với giao diện dùng nó.
      ignores: ["**/*.test.{ts,tsx}"],
    },
  ];
}

/** Giữ packages/core là hàm thuần. */
export const coreBoundaries = [
  restrictImports("core-boundaries", ["src/**/*.ts"], [FRAMEWORK_OR_WORKSPACE]),
];
