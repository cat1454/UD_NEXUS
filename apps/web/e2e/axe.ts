// Tiện ích axe dùng chung cho E2E (T-043). Các spec sau (T-081, T-119, T-128) gọi
// `expectNoWcagViolations` sau khi mở màn hình cần kiểm.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type TestInfo } from "@playwright/test";

/**
 * Nhóm quy tắc WCAG 2.0, 2.1, 2.2 mức A và AA mà axe-core 4.14 có. Không có thẻ `wcag22a` vì
 * bản này chưa có quy tắc nào gắn thẻ đó.
 */
export const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] as const;

type AxeResults = Awaited<ReturnType<AxeBuilder["analyze"]>>;
type AxeViolation = AxeResults["violations"][number];

/** Chạy axe trên trang (hoặc nội dung) đang mở, chỉ với các quy tắc WCAG A/AA. */
export function analyzeWcag(page: Page): Promise<AxeResults> {
  return new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze();
}

/** Mỗi vi phạm thành một dòng: mã quy tắc, mức ảnh hưởng, mô tả, phần tử và cách sửa. */
export function formatViolations(violations: readonly AxeViolation[]): string[] {
  return violations.map((violation) => {
    const nodes = violation.nodes
      .map((node) => `    - ${node.target.join(" ")}\n      ${node.failureSummary ?? ""}`)
      .join("\n");
    return `[${violation.impact ?? "unknown"}] ${violation.id}: ${violation.help}\n  ${violation.helpUrl}\n${nodes}`;
  });
}

/**
 * Kiểm trang đang mở không có vi phạm WCAG A/AA theo axe. Đính kèm toàn bộ kết quả vào báo cáo
 * HTML để xem chi tiết khi lỗi.
 */
export async function expectNoWcagViolations(page: Page, testInfo: TestInfo): Promise<void> {
  const results = await analyzeWcag(page);
  await testInfo.attach("axe-results.json", {
    body: JSON.stringify(results, null, 2),
    contentType: "application/json",
  });
  // axe phải thực sự chạy quy tắc trên trang, không xanh vì không kiểm gì.
  expect(results.passes.length, "axe không chạy được quy tắc nào").toBeGreaterThan(0);
  expect(formatViolations(results.violations), "vi phạm WCAG A/AA theo axe").toEqual([]);
}
