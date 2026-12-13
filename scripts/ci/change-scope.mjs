// Phạm vi thay đổi của PR cho các job nặng trong ci.yml (#235).
// Các job vẫn là check bắt buộc nên không được bỏ hẳn (check "skipped" được tính là đạt): job vẫn chạy,
// chỉ bỏ các bước nặng khi diff của cả PR so với nhánh đích không cần tới chúng.
//   code     false khi PR chỉ sửa tài liệu: build-test chỉ chạy Prettier, db-migrate bỏ hết.
//   compose  true khi PR đụng tới thứ smoke test Docker Compose kiểm tra: image, Compose, phụ thuộc,
//            Prisma/seed, mã khởi động Realtime/Worker, health check, cấu hình môi trường và mailer.
// Push lên develop/main luôn chạy đủ. Chạy: node scripts/ci/change-scope.mjs (cần gh và GH_TOKEN).
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** API "List pull request files" trả tối đa 3000 tệp; chạm trần thì không chắc đủ danh sách. */
export const PR_FILES_API_LIMIT = 3000;

// Test của app và package không vào image. Test trong scripts/docker/ thì chính là smoke test.
const APP_TEST_FILE = /^(apps|packages)\/.*\.(test|spec)\.[cm]?[jt]sx?$/;

// Tài liệu không ảnh hưởng mã. Trừ api.json: errors.test.ts của packages/core đọc tệp này.
const DOCS_ONLY = [/^docs\//, /\.md$/, /^\.github\/ISSUE_TEMPLATE\//, /^\.github\/CODEOWNERS$/];
const DOCS_READ_BY_TESTS = [/^docs\/design\/data\/api\.json$/];

const COMPOSE_INPUTS = [
  // Image, Compose và chính cấu hình CI của smoke test
  /(^|\/)Dockerfile[^/]*$/,
  /^\.dockerignore$/,
  /^docker\//,
  /^docker-compose[^/]*\.ya?ml$/,
  /^\.env\.example$/,
  /^\.github\/compose-cache[^/]*\.yml$/,
  /^\.github\/workflows\/ci\.yml$/,
  /^scripts\/docker\//,
  /^scripts\/ci\//,
  // Phụ thuộc và cách build trong image
  /(^|\/)package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^pnpm-workspace\.yaml$/,
  /^\.npmrc$/,
  /^\.nvmrc$/,
  /(^|\/)turbo\.json$/,
  /^packages\/tsconfig\//,
  // Container migrate: áp migration rồi seed
  /^packages\/db\/prisma\//,
  /^packages\/db\/prisma\.config\.ts$/,
  /^packages\/db\/src\/seed\//,
  // Mã chạy lúc khởi động mà smoke test kiểm tra
  /^packages\/core\/src\/env\.ts$/,
  /^packages\/mailer\/src\//,
  /^apps\/(realtime|worker)\/src\//,
  /^apps\/web\/next\.config\.[cm]?[jt]s$/,
  /^apps\/web\/app\/api\/v1\/health\//,
  /^apps\/web\/lib\/health\//,
];

const matchesAny = (patterns, file) => patterns.some((pattern) => pattern.test(file));

export function isDocsOnlyFile(file) {
  return matchesAny(DOCS_ONLY, file) && !matchesAny(DOCS_READ_BY_TESTS, file);
}

export function isComposeInput(file) {
  return matchesAny(COMPOSE_INPUTS, file) && !APP_TEST_FILE.test(file);
}

/** Phạm vi đầy đủ: dùng cho push, hoặc khi không chắc có đủ danh sách tệp của PR. */
export const FULL_SCOPE = Object.freeze({ code: true, compose: true, composeFiles: [] });

/**
 * Phân loại danh sách tệp đổi trong PR. Danh sách rỗng hoặc chạm trần API thì chạy đủ,
 * vì khi đó không chắc đã thấy hết thay đổi.
 */
export function classifyChanges(files) {
  if (files.length === 0 || files.length >= PR_FILES_API_LIMIT) return FULL_SCOPE;
  const composeFiles = files.filter(isComposeInput);
  return {
    code: !files.every(isDocsOnlyFile),
    compose: composeFiles.length > 0,
    composeFiles,
  };
}

function listPullRequestFiles(repository, prNumber) {
  const stdout = execFileSync(
    "gh",
    [
      "api",
      "--paginate",
      `repos/${repository}/pulls/${prNumber}/files?per_page=100`,
      "--jq",
      ".[].filename",
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  return stdout.split("\n").filter((line) => line !== "");
}

/** Phạm vi cho lượt chạy hiện tại; `listFiles` thay được trong test. */
export function resolveScope(env, listFiles = listPullRequestFiles) {
  if (env.GITHUB_EVENT_NAME !== "pull_request") {
    console.log(`Sự kiện ${env.GITHUB_EVENT_NAME}: chạy đủ mọi bước.`);
    return FULL_SCOPE;
  }
  if (!env.GITHUB_REPOSITORY || !env.PR_NUMBER) {
    throw new Error("Thiếu GITHUB_REPOSITORY hoặc PR_NUMBER để lấy danh sách tệp của PR.");
  }
  let files;
  try {
    files = listFiles(env.GITHUB_REPOSITORY, env.PR_NUMBER);
  } catch (error) {
    // Không lấy được danh sách thì chạy đủ như trước #235, không chặn PR vì lỗi mạng tạm thời.
    console.log(`::warning::Không lấy được danh sách tệp của PR, chạy đủ mọi bước: ${error.message}`);
    return FULL_SCOPE;
  }
  console.log(`PR #${env.PR_NUMBER} đổi ${files.length} tệp so với nhánh đích.`);
  return classifyChanges(files);
}

function report(scope) {
  if (!scope.code) {
    console.log(
      "::notice title=PR chỉ sửa tài liệu::build-test chỉ chạy Prettier, db-migrate và compose-smoke bỏ các bước nặng.",
    );
  } else if (!scope.compose) {
    console.log(
      "::notice title=Bỏ qua smoke test Compose::PR không đụng Docker, Compose, phụ thuộc, Prisma/seed hay mã khởi động. Push lên develop vẫn chạy đủ.",
    );
  }
  for (const file of scope.composeFiles.slice(0, 20)) {
    console.log(`  cần smoke test Compose: ${file}`);
  }
}

function main() {
  const scope = resolveScope(process.env);
  report(scope);
  const output = `code=${scope.code}\ncompose=${scope.compose}\n`;
  console.log(output.trim());
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
