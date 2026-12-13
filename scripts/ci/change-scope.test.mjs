// Test phân loại tệp đổi trong PR cho ci.yml (#235). Chạy: node --test scripts/ci/change-scope.test.mjs
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  FULL_SCOPE,
  PR_FILES_API_LIMIT,
  classifyChanges,
  isComposeInput,
  isDocsOnlyFile,
  resolveScope,
} from "./change-scope.mjs";

const PR_ENV = { GITHUB_EVENT_NAME: "pull_request", GITHUB_REPOSITORY: "o/r", PR_NUMBER: "1" };
const withoutLogs = (fn) => {
  const original = console.log;
  console.log = () => {};
  try {
    return fn();
  } finally {
    console.log = original;
  }
};

describe("isDocsOnlyFile", () => {
  test("tài liệu, ảnh minh chứng và Markdown ở mọi thư mục là tài liệu", () => {
    for (const file of [
      "docs/project/plan.json",
      "docs/project/evidence/t-027-swagger-ui.png",
      "docs/design/02-tai-lieu-api.md",
      "README.md",
      "apps/web/AGENTS.md",
      ".github/pull_request_template.md",
      ".github/CODEOWNERS",
    ]) {
      assert.equal(isDocsOnlyFile(file), true, file);
    }
  });

  test("api.json không phải tài liệu thuần vì test của packages/core đọc nó", () => {
    assert.equal(isDocsOnlyFile("docs/design/data/api.json"), false);
    assert.equal(isDocsOnlyFile("docs/design/data/analysis.json"), true);
  });

  test("mã nguồn và cấu hình không phải tài liệu", () => {
    for (const file of ["apps/web/lib/me/handlers.ts", "package.json", ".github/workflows/ci.yml"]) {
      assert.equal(isDocsOnlyFile(file), false, file);
    }
  });
});

describe("isComposeInput", () => {
  test("image, Compose, phụ thuộc, Prisma/seed và mã khởi động cần smoke test", () => {
    for (const file of [
      "Dockerfile",
      "docker/minio/Dockerfile",
      ".dockerignore",
      "docker-compose.yml",
      "docker-compose.staging.yml",
      ".env.example",
      ".github/compose-cache.yml",
      ".github/workflows/ci.yml",
      "scripts/docker/compose-smoke.test.mjs",
      "scripts/ci/change-scope.mjs",
      "package.json",
      "apps/web/package.json",
      "pnpm-lock.yaml",
      "apps/web/turbo.json",
      "packages/tsconfig/base.json",
      "packages/db/prisma/schema/account.prisma",
      "packages/db/prisma/migrations/20261210_x/migration.sql",
      "packages/db/src/seed/email-domains-seed.json",
      "packages/core/src/env.ts",
      "packages/mailer/src/config.ts",
      "apps/realtime/src/server.ts",
      "apps/worker/src/index.ts",
      "apps/web/next.config.ts",
      "apps/web/app/api/v1/health/ready/route.ts",
      "apps/web/lib/health/handlers.ts",
    ]) {
      assert.equal(isComposeInput(file), true, file);
    }
  });

  test("mã nghiệp vụ, test và tài liệu không cần smoke test", () => {
    for (const file of [
      "apps/web/lib/admin/email-domains/handlers.ts",
      "apps/web/app/api/v1/admin/email-domains/route.ts",
      "apps/web/components/ui/button.tsx",
      "packages/core/src/admin/email-domain.ts",
      "packages/db/src/testing/index.ts",
      "apps/worker/src/schedule.test.ts",
      "apps/realtime/src/realtime.integration.test.ts",
      "packages/mailer/src/mailer.test.ts",
      "docs/project/05-trien-khai.md",
    ]) {
      assert.equal(isComposeInput(file), false, file);
    }
  });
});

describe("classifyChanges", () => {
  test("PR chỉ sửa tài liệu bỏ cả phần mã lẫn smoke test", () => {
    const scope = classifyChanges(["docs/project/plan.json", "README.md"]);
    assert.deepEqual(scope, { code: false, compose: false, composeFiles: [] });
  });

  test("PR tính năng Web chạy phần mã nhưng bỏ smoke test", () => {
    const scope = classifyChanges([
      "apps/web/lib/admin/email-domains/handlers.ts",
      "packages/core/src/index.ts",
      "docs/project/evidence/t-027-swagger-ui.png",
    ]);
    assert.equal(scope.code, true);
    assert.equal(scope.compose, false);
  });

  test("chỉ một tệp Docker trong diff cũng đủ để chạy smoke test và liệt kê tệp đó", () => {
    const scope = classifyChanges(["apps/web/lib/me/handlers.ts", "pnpm-lock.yaml"]);
    assert.equal(scope.compose, true);
    assert.deepEqual(scope.composeFiles, ["pnpm-lock.yaml"]);
  });

  test("danh sách rỗng hoặc chạm trần API thì chạy đủ", () => {
    assert.equal(classifyChanges([]), FULL_SCOPE);
    const tooMany = Array.from({ length: PR_FILES_API_LIMIT }, (_, i) => `docs/f${i}.md`);
    assert.equal(classifyChanges(tooMany), FULL_SCOPE);
  });
});

describe("resolveScope", () => {
  test("push lên develop chạy đủ mà không gọi API", () => {
    const scope = withoutLogs(() =>
      resolveScope({ GITHUB_EVENT_NAME: "push" }, () => assert.fail("không được gọi API")),
    );
    assert.equal(scope, FULL_SCOPE);
  });

  test("PR phân loại theo danh sách tệp lấy từ API", () => {
    const scope = withoutLogs(() => resolveScope(PR_ENV, () => ["docs/a.md"]));
    assert.equal(scope.code, false);
  });

  test("không lấy được danh sách tệp thì chạy đủ", () => {
    const scope = withoutLogs(() =>
      resolveScope(PR_ENV, () => {
        throw new Error("HTTP 502");
      }),
    );
    assert.equal(scope, FULL_SCOPE);
  });

  test("thiếu số PR là lỗi cấu hình workflow, không âm thầm chạy đủ", () => {
    assert.throws(
      () => resolveScope({ GITHUB_EVENT_NAME: "pull_request", GITHUB_REPOSITORY: "o/r" }),
      /PR_NUMBER/,
    );
  });
});
