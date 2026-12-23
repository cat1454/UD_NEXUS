// Gộp các dòng log quan sát sinh ra trong cùng một vòng event loop thành một lần ghi. Trong container,
// stdout là pipe và Node ghi đồng bộ: mỗi bắt tay một lời gọi ghi thì đợt nối lại bị nghẽn ở log.

/**
 * Linux chỉ bảo đảm lần ghi vào pipe không quá 4096 byte (PIPE_BUF) không bị xen giữa. Nhiều tiến trình
 * Realtime dùng chung stdout của container, ghi dài hơn thì dòng log của chúng lẫn vào nhau.
 */
export const MAX_CHUNK_BYTES = 4096;

interface LineSink {
  write(chunk: string): unknown;
}

export interface LineWriter {
  readonly write: (line: string) => void;
  /** Ghi ngay phần còn chờ; gọi khi tiến trình thoát. */
  readonly flush: () => void;
}

export function createLineWriter(sink: LineSink): LineWriter {
  let lines: string[] = [];
  let isScheduled = false;

  const flush = (): void => {
    isScheduled = false;
    if (lines.length === 0) return;
    const pending = lines;
    lines = [];
    let chunk = "";
    let bytes = 0;
    for (const line of pending) {
      const size = Buffer.byteLength(line) + 1;
      if (bytes > 0 && bytes + size > MAX_CHUNK_BYTES) {
        sink.write(chunk);
        chunk = "";
        bytes = 0;
      }
      chunk += `${line}\n`;
      bytes += size;
    }
    sink.write(chunk);
  };

  return {
    write: (line) => {
      lines.push(line);
      if (isScheduled) return;
      isScheduled = true;
      setImmediate(flush);
    },
    flush,
  };
}
