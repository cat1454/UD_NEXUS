export type Point = { x: number; y: number; perch?: string };
export const home: Point = { x: 1, y: 1 };
export const clamp = (value: number) => Math.max(0, Math.min(1, value));
const key = "ud-nexus.mascot.position";

export function restore(): Point {
  try {
    const p: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (
      p &&
      typeof p === "object" &&
      "x" in p &&
      "y" in p &&
      typeof p.x === "number" &&
      typeof p.y === "number" &&
      Number.isFinite(p.x) &&
      Number.isFinite(p.y)
    ) {
      return {
        x: clamp(p.x),
        y: clamp(p.y),
        perch: "perch" in p && typeof p.perch === "string" ? p.perch : undefined,
      };
    }
  } catch {
    /* Bộ nhớ bị chặn hoặc dữ liệu cũ bị hỏng. */
  }
  return home;
}

export function save(point: Point) {
  try {
    localStorage.setItem(key, JSON.stringify(point));
  } catch {
    /* Vẫn chơi được khi không có bộ nhớ. */
  }
}

// Tọa độ chuẩn hóa theo vùng di chuyển của góc trên trái linh vật.
export function offset(area: HTMLElement, origin: Point, dx: number, dy: number): Point {
  return {
    x: clamp(origin.x + dx / Math.max(1, area.clientWidth)),
    y: clamp(origin.y + dy / Math.max(1, area.clientHeight)),
  };
}

export function perches(area: HTMLElement): Point[] {
  const box = area.getBoundingClientRect();
  const size = area.querySelector("button")!.offsetWidth;
  if (!box.width || !box.height) return [];
  const obstacles = Array.from(
    document.querySelectorAll("a, summary, main p, main h1, header, button"),
    (node) => {
      if (area.contains(node)) return [];
      if (node.matches("main p,main h1")) {
        const range = document.createRange();
        range.selectNodeContents(node);
        return Array.from(range.getClientRects());
      }
      return Array.from(node.getClientRects());
    },
  ).flat();
  const result: Point[] = [];
  for (const node of document.querySelectorAll<HTMLAnchorElement>("a[data-perch]")) {
    const r = node.getBoundingClientRect();
    if (
      !r.width ||
      r.top < 0 ||
      r.bottom > innerHeight ||
      r.left < 0 ||
      r.right > innerWidth ||
      !node.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    )
      continue;
    // Thanh điều hướng dưới có viền trên 1px.
    const top = Math.min(r.top - size, box.bottom);
    if (top < box.top || r.top - size > box.bottom + 1) continue;
    for (const fraction of [0.5, 0.8, 0.2, 0.88, 0.12]) {
      const left = r.left + (r.width - size) * fraction;
      if (left < box.left || left > box.right) continue;
      if (
        obstacles.some(
          (o) => o.left < left + size && o.right > left && o.top < top + size && o.bottom > top,
        )
      )
        continue;
      result.push({
        x: (left - box.left) / box.width,
        y: clamp((top - box.top) / box.height),
        perch: node.dataset.perch + ":" + node.pathname,
      });
      break;
    }
  }
  return result;
}

const BLOCKER_SELECTOR =
  "button,a,input,select,textarea,summary,[role=button],table,label,[data-tone]";

function isBlocked(area: HTMLElement, x: number, y: number, size: number): boolean {
  const fractions = [0.15, 0.5, 0.85] as const;
  return fractions.some((fy) => {
    const py = y + size * fy;
    if (py < 0 || py >= window.innerHeight) return false;
    return fractions.some((fx) => {
      const px = x + size * fx;
      if (px < 0 || px >= window.innerWidth) return false;
      return document
        .elementsFromPoint(px, py)
        .some((el) => !area.contains(el) && el.closest(BLOCKER_SELECTOR));
    });
  });
}

export function resolve(area: HTMLElement, p: Point): Point {
  if (p === home && area.hasAttribute("data-avoid-controls")) {
    // Giữ vị trí nghỉ mặc định tránh đè lên nút, ô nhập, bảng và nhãn trạng thái.
    const box = area.getBoundingClientRect();
    const size = area.querySelector("button")!.offsetWidth;
    if (!box.height || !box.width || !size) return p;
    if (!isBlocked(area, box.right, box.bottom, size)) return home;
    const canTuck = window.innerWidth >= 768;
    // Nép mép phải: dời sang phải 32px so với home để khuất bớt một phần thân.
    const tucked: Point = { x: 1 + 32 / box.width, y: 1 };
    if (canTuck && !isBlocked(area, box.right + 32, box.bottom, size)) return tucked;
    for (const [dx, dy] of [
      [size + 8, 0],
      [2 * (size + 8), 0],
      [0, size + 8],
      [box.width, 0],
    ] as const) {
      if (dx > box.width || dy > box.height) continue;
      if (!isBlocked(area, box.right - dx, box.bottom - dy, size)) {
        return { x: 1 - dx / box.width, y: 1 - dy / box.height };
      }
    }
    return canTuck ? tucked : home;
  }
  if (!p.perch) return p;
  return perches(area).find((target) => target.perch === p.perch) ?? { ...home, perch: p.perch };
}

export function destination(area: HTMLElement, origin: Point, down: boolean): Point {
  const choices = perches(area).filter((p) => (down ? p.y > origin.y : p.y < origin.y));
  return choices[Math.floor(Math.random() * choices.length)] ?? { x: origin.x, y: down ? 1 : 0 };
}
