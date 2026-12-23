/**
 * Chạy `run` lần lượt theo từng khóa. Lượt đang chờ đọc trạng thái khi bắt đầu nên thay được cho mọi yêu
 * cầu tới sau: tại mỗi thời điểm một khóa có nhiều nhất một lượt đang chạy và một lượt chờ. `run` phải tự
 * xử lý lỗi của mình.
 */
export function createKeyedQueue(run: (key: string) => Promise<void>) {
  const latest = new Map<string, Promise<void>>();
  const waiting = new Map<string, Promise<void>>();

  return function request(key: string): Promise<void> {
    const queued = waiting.get(key);
    if (queued !== undefined) return queued;
    const next = (latest.get(key) ?? Promise.resolve())
      .then(() => {
        waiting.delete(key);
        return run(key);
      })
      .finally(() => {
        if (latest.get(key) === next) latest.delete(key);
      });
    latest.set(key, next);
    waiting.set(key, next);
    return next;
  };
}
