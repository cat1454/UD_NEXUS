import { describe, expect, it, vi } from "vitest";

import { MAX_CHUNK_BYTES, createLineWriter } from "./log-writer";

const nextLoop = () => new Promise((resolve) => setImmediate(resolve));

describe("createLineWriter", () => {
  it("gộp các dòng cùng vòng event loop, giữ thứ tự và mỗi dòng một bản ghi", async () => {
    const sink = { write: vi.fn() };
    const writer = createLineWriter(sink);

    writer.write('{"a":1}');
    writer.write('{"b":2}');
    await nextLoop();
    writer.write('{"c":3}');
    await nextLoop();

    expect(sink.write.mock.calls).toEqual([['{"a":1}\n{"b":2}\n'], ['{"c":3}\n']]);
  });

  it("chia thành các lần ghi không quá 4096 byte và không cắt giữa dòng", async () => {
    const sink = { write: vi.fn<(chunk: string) => void>() };
    const writer = createLineWriter(sink);
    const lines = Array.from({ length: 60 }, (_, index) => `${index}:${"ă".repeat(100)}`);

    lines.forEach(writer.write);
    await nextLoop();

    const chunks = sink.write.mock.calls.map(([chunk]) => chunk);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(Buffer.byteLength(chunk)).toBeLessThanOrEqual(MAX_CHUNK_BYTES);
      expect(chunk.endsWith("\n")).toBe(true);
    }
    expect(chunks.join("")).toBe(`${lines.join("\n")}\n`);
  });

  it("flush ghi ngay phần đang chờ và không ghi lại lần nữa", async () => {
    const sink = { write: vi.fn() };
    const writer = createLineWriter(sink);

    writer.write("cuối");
    writer.flush();
    await nextLoop();

    expect(sink.write.mock.calls).toEqual([["cuối\n"]]);
  });
});
