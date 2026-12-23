const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Đủ cho mọi danh sách; số lớn hơn coi như gõ nhầm và về trang 1. */
const PAGE_PATTERN = /^[1-9]\d{0,3}$/;
/** Trên đường dẫn, "tất cả" phải khác với "chưa chọn" ở những màn mặc định lọc sẵn. */
const ALL = "all";

/**
 * Đổi tham số trên URL mà không tải lại trang từ máy chủ; `useSearchParams` tự cập nhật theo. Đọc từ
 * `window.location` nên hai lần đổi liên tiếp không ghi đè nhau. Giá trị rỗng là bỏ tham số.
 */
export function replaceUrlParams(changes: Readonly<Record<string, string>>): void {
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === "") params.delete(key);
    else params.set(key, value);
  }
  const query = params.toString();
  if (query === new URLSearchParams(window.location.search).toString()) return;
  window.history.replaceState(null, "", `${window.location.pathname}${query && `?${query}`}`);
}

/** Số trang từ URL; thiếu hoặc sai định dạng thì về trang 1. */
export function parsePageParam(value: string): number {
  return PAGE_PATTERN.test(value) ? Number(value) : 1;
}

/** Trang 1 là mặc định nên không ghi lên URL. */
export function pageParam(page: number): string {
  return page <= 1 ? "" : String(page);
}

/** Mã định danh từ URL; sai định dạng thì coi như không lọc. */
export function parseIdParam(value: string): string {
  return UUID_PATTERN.test(value) ? value : "";
}

/** Giá trị bộ lọc từ URL; thiếu hoặc lạ thì dùng mặc định của màn. */
export function parseChoiceParam<T extends string>(
  value: string,
  choices: readonly T[],
  fallback: T,
): T {
  if (value === "") return fallback;
  const wanted = value === ALL ? "" : value;
  return choices.find((choice) => choice === wanted) ?? fallback;
}

/** Ghi bộ lọc lên URL: mặc định thì bỏ tham số, "tất cả" (chuỗi rỗng) thì ghi rõ. */
export function choiceParam<T extends string>(value: T, fallback: T): string {
  if (value === fallback) return "";
  return value === "" ? ALL : value;
}
