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
  window.history.replaceState(null, "", `${window.location.pathname}${query && `?${query}`}`);
}
