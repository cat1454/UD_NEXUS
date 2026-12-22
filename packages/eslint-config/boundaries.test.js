import assert from "node:assert/strict";
import { test } from "node:test";

import { Linter } from "eslint";
import tseslint from "typescript-eslint";

import { appBoundaries, coreBoundaries } from "./boundaries.js";

const parser = {
  files: ["**/*.{ts,tsx}"],
  languageOptions: { parser: /** @type {import("eslint").Linter.Parser} */ (tseslint.parser) },
};

/**
 * @param {import("eslint").Linter.Config[]} config
 * @param {string} filename
 * @param {string} specifier
 */
function isBlocked(config, filename, specifier) {
  const messages = new Linter().verify(
    `import type { X } from "${specifier}";\nexport type Y = X;\n`,
    [parser, ...config],
    { filename },
  );
  assert.ok(
    messages.every((message) => message.ruleId === "no-restricted-imports"),
    JSON.stringify(messages),
  );
  return messages.length > 0;
}

const ROUTE = "app/api/v1/teams/route.ts";
const HANDLER = "lib/teams/handlers.ts";

test("app không import app khác qua tên package hay đường dẫn tương đối", () => {
  assert.equal(isBlocked(appBoundaries("web"), HANDLER, "@ud-nexus/worker"), true);
  assert.equal(isBlocked(appBoundaries("web"), HANDLER, "../../../worker/src/index"), true);
  assert.equal(isBlocked(appBoundaries("worker"), "src/index.ts", "../../web/lib/db"), true);
  assert.equal(isBlocked(appBoundaries("realtime"), "src/a/b.ts", "../../../apps/web/x"), true);
});

test("app vẫn import được package dùng chung và tệp của chính mình", () => {
  assert.equal(isBlocked(appBoundaries("web"), HANDLER, "@ud-nexus/db"), false);
  assert.equal(isBlocked(appBoundaries("web"), HANDLER, "@/lib/web-push"), false);
  assert.equal(isBlocked(appBoundaries("worker"), "src/index.ts", "@ud-nexus/core/team"), false);
  assert.equal(isBlocked(appBoundaries("worker"), "src/index.ts", "./worker/run"), false);
});

test("route.ts không gọi thẳng CSDL và vẫn bị chặn import app khác", () => {
  assert.equal(isBlocked(appBoundaries("web"), ROUTE, "@ud-nexus/db"), true);
  assert.equal(isBlocked(appBoundaries("web"), ROUTE, "@prisma/client"), true);
  assert.equal(isBlocked(appBoundaries("web"), ROUTE, "@ud-nexus/worker"), true);
  assert.equal(isBlocked(appBoundaries("web"), ROUTE, "@/lib/teams/handlers"), false);
});

test("lib không gọi ngược components và vẫn bị chặn import app khác", () => {
  assert.equal(isBlocked(appBoundaries("web"), HANDLER, "@/components/ui"), true);
  assert.equal(isBlocked(appBoundaries("web"), HANDLER, "../../components/ui/icons"), true);
  assert.equal(isBlocked(appBoundaries("web"), HANDLER, "@/lib/shell/viewer"), false);
  assert.equal(isBlocked(appBoundaries("web"), "components/a.tsx", "@/components/ui"), false);
  assert.equal(isBlocked(appBoundaries("web"), "lib/a.test.ts", "@/components/ui"), false);
  assert.equal(isBlocked(appBoundaries("web"), "lib/a.test.ts", "@ud-nexus/worker"), true);
});

test("packages/core không phụ thuộc framework, CSDL hay package khác", () => {
  for (const specifier of [
    "next/server",
    "react",
    "bullmq",
    "@prisma/client",
    "@ud-nexus/db",
    "../../../apps/web/lib/db",
  ]) {
    assert.equal(isBlocked(coreBoundaries, "src/team/rules.ts", specifier), true, specifier);
  }
  for (const specifier of ["zod", "../api", "./next-step", "node:crypto"]) {
    assert.equal(isBlocked(coreBoundaries, "src/team/rules.ts", specifier), false, specifier);
  }
});
