import type { ReactNode } from "react";

/**
 * Prop nội dung (lý do khóa nút, lỗi, gợi ý) có thật sự được truyền không. `undefined`, `null`, `false`
 * và chuỗi rỗng coi như không có, để `error={cond && "…"}` không bật trạng thái lỗi với nội dung trống.
 */
export function hasContent(node: ReactNode): boolean {
  return node !== undefined && node !== null && node !== false && node !== "";
}
