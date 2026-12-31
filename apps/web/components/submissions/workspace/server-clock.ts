// Đồng hồ ước lượng giờ máy chủ từ mốc tải trang cộng thời gian đã trôi trên máy khách.

export interface ServerClock {
  readonly nowIso: () => string;
}

export function createServerClock(
  serverNowIso: string,
  clientNow: () => number = Date.now,
): ServerClock {
  const baseServerMs = Date.parse(serverNowIso);
  const baseClientMs = clientNow();

  return {
    nowIso() {
      const currentClientMs = clientNow();
      if (!Number.isFinite(baseServerMs)) {
        return new Date(currentClientMs).toISOString();
      }
      const elapsedMs = Math.max(0, currentClientMs - baseClientMs);
      return new Date(baseServerMs + elapsedMs).toISOString();
    },
  };
}
