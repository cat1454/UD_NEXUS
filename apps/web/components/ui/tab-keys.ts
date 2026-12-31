/**
 * Vị trí tab kế tiếp khi bấm phím trong `tablist` (WAI-ARIA Tabs): mũi tên đi vòng, Home/End về hai đầu.
 * Trả `null` khi phím không dùng để chuyển tab.
 */
export function nextTabIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowRight":
      return (current + 1) % count;
    case "ArrowLeft":
      return (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
