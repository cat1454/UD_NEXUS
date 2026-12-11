// Quyết định khi nào job pr-gate chạy các bước kiểm tra kế hoạch và ghi commit status `plan`.
// Mỗi job GitHub Actions bị tính tròn lên 1 phút, nên PR không sửa tệp kế hoạch chỉ ghi status
// thành công thay vì dựng Node, Python và chạy cả bộ kiểm tra.

export const PLAN_STATUS_CONTEXT = "plan";

// Giữ khớp với `on.push.paths` của .github/workflows/plan-check.yml (plan-scope.test.mjs kiểm tra).
// Mục kết thúc bằng "/" khớp cả thư mục; mục khác khớp đúng một tệp.
export const PLAN_PATHS = Object.freeze([
  "docs/project/",
  "docs/design/",
  "scripts/project/",
  "scripts/design/",
  ".github/actions/plan-check/",
  ".github/workflows/plan-check.yml",
  ".github/workflows/pr-gate.yml",
  ".github/CODEOWNERS",
  ".github/pull_request_template.md",
  "CONTRIBUTING.md",
]);

const RECHECK_ACTIONS = new Set(["opened", "synchronize", "reopened"]);

/** Tệp có thuộc phạm vi kế hoạch hay không. */
export function isPlanPath(path) {
  return PLAN_PATHS.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p));
}

/**
 * Lượt chạy này có cần ghi lại status `plan` cho commit đầu PR không.
 * Review và sửa tiêu đề/mô tả không đổi mã nên giữ status đã ghi; đổi nhánh đích thì kiểm lại
 * vì merge ref đổi theo.
 */
export function shouldEvaluatePlan({ eventName, action, changes }) {
  if (eventName !== "pull_request") return false;
  if (RECHECK_ACTIONS.has(action)) return true;
  return action === "edited" && Boolean(changes?.base);
}

/** Chọn chế độ cho lượt chạy: bỏ qua, ghi đạt ngay, hay chạy đủ bộ kiểm tra. */
export function planScope({ eventName, action, changes, files }) {
  if (!shouldEvaluatePlan({ eventName, action, changes })) return "skip";
  return files.some(isPlanPath) ? "full" : "pass";
}
