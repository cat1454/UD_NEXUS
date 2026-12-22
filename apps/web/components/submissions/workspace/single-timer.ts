// Hẹn giờ chỉ giữ một lịch: đặt lịch mới luôn hủy lịch cũ.

export interface SingleTimer {
  readonly start: (callback: () => void, delayMs: number) => void;
  readonly clear: () => void;
}

/** Chạy một lần sau `delayMs`. */
export function createTimeout(): SingleTimer {
  let id: ReturnType<typeof setTimeout> | null = null;
  const clear = () => {
    if (id !== null) clearTimeout(id);
    id = null;
  };
  return {
    clear,
    start: (callback, delayMs) => {
      clear();
      id = setTimeout(() => {
        id = null;
        callback();
      }, delayMs);
    },
  };
}

/** Lặp lại sau mỗi `delayMs` cho tới khi hủy. */
export function createInterval(): SingleTimer {
  let id: ReturnType<typeof setInterval> | null = null;
  const clear = () => {
    if (id !== null) clearInterval(id);
    id = null;
  };
  return {
    clear,
    start: (callback, delayMs) => {
      clear();
      id = setInterval(callback, delayMs);
    },
  };
}
