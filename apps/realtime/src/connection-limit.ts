// Giới hạn số kết nối đang mở của một tài khoản (T-502, ADR-50). Đếm trong bộ nhớ của từng tiến trình, nên
// chạy N tiến trình (REALTIME_PROCESSES) thì mức thực tế tối đa gấp N lần.
import { CONNECTIONS_NAMESPACE } from "@ud-nexus/core";

export const DEFAULT_CONNECTION_LIMIT = 10;

/**
 * Một tab mở tới 8 kết nối `/connections`: bộ đếm tin chưa đọc, trang kênh và tối đa 6 khung chat
 * (`DOCK_MAX_ENTRIES` của Web). Mức 40 đủ cho 5 tab.
 */
const LIMIT_BY_NAMESPACE: ReadonlyMap<string, number> = new Map([[CONNECTIONS_NAMESPACE, 40]]);

export function connectionLimitOf(namespace: string): number {
  return LIMIT_BY_NAMESPACE.get(namespace) ?? DEFAULT_CONNECTION_LIMIT;
}

export interface ConnectionLimiter {
  /** Giữ một chỗ và trả hàm nhả (gọi nhiều lần cũng chỉ nhả một chỗ); `null` khi đã hết chỗ. */
  readonly reserve: (namespace: string, userId: string) => (() => void) | null;
}

export function createConnectionLimiter(): ConnectionLimiter {
  const open = new Map<string, number>();
  return {
    reserve: (namespace, userId) => {
      const key = `${namespace} ${userId}`;
      const count = open.get(key) ?? 0;
      if (count >= connectionLimitOf(namespace)) return null;
      open.set(key, count + 1);
      let isReleased = false;
      return () => {
        if (isReleased) return;
        isReleased = true;
        const remaining = (open.get(key) ?? 1) - 1;
        if (remaining > 0) open.set(key, remaining);
        else open.delete(key);
      };
    },
  };
}
