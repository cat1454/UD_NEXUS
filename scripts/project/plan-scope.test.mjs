import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { PLAN_PATHS, isPlanPath, planScope, shouldEvaluatePlan } from "./plan-scope.mjs";

const pr = (action, files, changes) => ({ eventName: "pull_request", action, files, changes });

test("PR chỉ sửa mã ứng dụng ghi đạt ngay, không chạy bộ kiểm tra", () => {
  assert.equal(planScope(pr("synchronize", ["apps/web/app/page.tsx", "packages/core/src/index.ts"])), "pass");
});

test("PR sửa plan.json, tài liệu thiết kế hoặc công cụ kế hoạch chạy đủ bộ kiểm tra", () => {
  for (const file of [
    "docs/project/plan.json",
    "docs/design/data/api.json",
    "scripts/design/build_sheet.py",
    "scripts/project/plan-scope.mjs",
    ".github/actions/plan-check/action.yml",
    ".github/workflows/pr-gate.yml",
    ".github/CODEOWNERS",
    "CONTRIBUTING.md",
  ]) {
    assert.equal(planScope(pr("opened", ["apps/web/x.ts", file])), "full", file);
  }
});

test("tệp chỉ trùng tiền tố tên, không nằm trong thư mục kế hoạch, không bị tính", () => {
  assert.equal(isPlanPath("docs/projects-old/a.md"), false);
  assert.equal(isPlanPath("CONTRIBUTING.md.bak"), false);
  assert.equal(isPlanPath("docs/README.md"), false);
});

test("review và sửa mô tả PR giữ status đã ghi", () => {
  assert.equal(shouldEvaluatePlan({ eventName: "pull_request_review", action: "submitted" }), false);
  assert.equal(planScope(pr("edited", ["docs/project/plan.json"], { body: { from: "" } })), "skip");
  assert.equal(planScope(pr("ready_for_review", ["docs/project/plan.json"])), "skip");
});

test("đổi nhánh đích thì kiểm tra lại", () => {
  assert.equal(planScope(pr("edited", ["docs/project/plan.json"], { base: { ref: { from: "main" } } })), "full");
});

test("danh sách đường dẫn khớp on.push.paths của plan-check.yml", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/plan-check.yml", import.meta.url), "utf8");
  const pushPaths = [...workflow.matchAll(/^\s+- "([^"]+)"\s*$/gm)].map((m) => m[1]);
  const expected = PLAN_PATHS.map((p) => (p.endsWith("/") ? `${p}**` : p));
  assert.deepEqual(pushPaths, expected);
});
