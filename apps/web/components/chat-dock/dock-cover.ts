// Nhận biết khung chat nổi đang che phần tử vừa nhận focus trên trang (WCAG 2.4.11).

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Các điểm lấy mẫu trên phần nhìn thấy của phần tử: giữa và bốn điểm ở một phần tư mỗi chiều. */
export function samplePoints(
  box: Box,
  viewport: { readonly width: number; readonly height: number },
): readonly { readonly x: number; readonly y: number }[] {
  const left = Math.max(0, box.left);
  const top = Math.max(0, box.top);
  const right = Math.min(viewport.width, box.right);
  const bottom = Math.min(viewport.height, box.bottom);
  if (right <= left || bottom <= top) return [];
  const at = (fx: number, fy: number) => ({
    x: left + (right - left) * fx,
    y: top + (bottom - top) * fy,
  });
  return [at(0.5, 0.5), at(0.25, 0.25), at(0.75, 0.25), at(0.25, 0.75), at(0.75, 0.75)];
}

/** Khóa của những khung nổi đang nằm trên phần lớn phần tử. Hộp thoại hay menu ở trên khung thì không tính. */
export function dockKeysCovering(target: Element): readonly string[] {
  const points = samplePoints(target.getBoundingClientRect(), {
    width: window.innerWidth,
    height: window.innerHeight,
  });
  const keys = points
    .map((point) => document.elementFromPoint(point.x, point.y)?.closest("[data-dock-key]"))
    .flatMap((element) => (element instanceof HTMLElement ? [element.dataset.dockKey ?? ""] : []));
  return keys.length > points.length / 2 ? [...new Set(keys)] : [];
}

const TYPING_SELECTOR = "input, textarea, select, [contenteditable='true']";

/** Người dùng đang nhập liệu ở chỗ khác: tin mới không được bật khung lên che hoặc chiếm chỗ đang gõ, kể cả ô nhập của khung chat khác. */
export function isTypingElsewhere(active: Element | null, ownKey: string): boolean {
  if (!active) return false;
  const dock = active.closest("[data-dock-key]");
  if (dock && (dock as HTMLElement).dataset?.dockKey === ownKey) return false;
  return active.matches(TYPING_SELECTOR);
}
