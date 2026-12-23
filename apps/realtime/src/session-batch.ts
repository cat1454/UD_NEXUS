// Gộp các lượt tra phiên lúc bắt tay thành một truy vấn. Khi máy chủ khởi động lại, hàng nghìn client nối
// lại gần như cùng lúc; mỗi người một truy vấn thì CPU của Realtime dồn vào Prisma và hàng đợi pool.
// Không lưu đệm: mỗi lượt bắt tay vẫn đọc CSDL sau khi kết nối tới, nên phiên vừa thu hồi vẫn bị từ chối.
import type { FindSessionByTokenHash, HandshakeSessionRecord } from "./session-auth";

/** Tra nhiều phiên theo hash token; hash không có phiên thì vắng mặt trong kết quả. */
export type FindSessionsByTokenHashes = (
  tokenHashes: readonly string[],
) => Promise<ReadonlyMap<string, HandshakeSessionRecord>>;

/** Đủ lớn để gom đợt nối lại, đủ nhỏ để một truy vấn không giữ event loop lâu khi đọc kết quả. */
export const SESSION_BATCH_MAX = 200;
/** Lượt tra chạy song song; chừa phần lớn pool cho sự kiện của phòng đang thảo luận. */
export const SESSION_BATCH_CONCURRENCY = 4;

/**
 * Khoảng cách tối thiểu giữa hai lô. Event loop thường chỉ nhận một, hai socket mỗi vòng, nên không chờ
 * thì lô nào cũng gần như một người.
 */
export const SESSION_BATCH_INTERVAL_MS = 10;

interface Waiter {
  readonly tokenHash: string;
  readonly resolve: (session: HandshakeSessionRecord | null) => void;
  readonly reject: (error: unknown) => void;
}

export function createBatchedSessionLookup(
  findMany: FindSessionsByTokenHashes,
): FindSessionByTokenHash {
  let waiting: Waiter[] = [];
  let running = 0;
  let isScheduled = false;
  let lastFlushAt = Number.NEGATIVE_INFINITY;

  async function runBatch(batch: readonly Waiter[]): Promise<void> {
    try {
      const sessions = await findMany([...new Set(batch.map((waiter) => waiter.tokenHash))]);
      for (const waiter of batch) waiter.resolve(sessions.get(waiter.tokenHash) ?? null);
    } catch (error) {
      for (const waiter of batch) waiter.reject(error);
    }
  }

  function flush(): void {
    isScheduled = false;
    lastFlushAt = performance.now();
    while (waiting.length > 0 && running < SESSION_BATCH_CONCURRENCY) {
      const batch = waiting.slice(0, SESSION_BATCH_MAX);
      waiting = waiting.slice(SESSION_BATCH_MAX);
      running += 1;
      void runBatch(batch).finally(() => {
        running -= 1;
        schedule();
      });
    }
  }

  /** Người đến lẻ được tra ngay; khi dồn dập thì gom tới đủ {@link SESSION_BATCH_INTERVAL_MS}. */
  function schedule(): void {
    if (isScheduled || waiting.length === 0) return;
    isScheduled = true;
    const wait = lastFlushAt + SESSION_BATCH_INTERVAL_MS - performance.now();
    if (wait <= 0) setImmediate(flush);
    else setTimeout(flush, wait);
  }

  return (tokenHash) =>
    new Promise((resolve, reject) => {
      waiting.push({ tokenHash, resolve, reject });
      schedule();
    });
}
