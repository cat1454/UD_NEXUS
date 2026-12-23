import { describe, expect, it } from "vitest";

import { createKeyedQueue } from "./keyed-queue";

const settle = () => new Promise((resolve) => setImmediate(resolve));

function createHeldRuns() {
  const runs: { readonly key: string; readonly release: () => void }[] = [];
  const request = createKeyedQueue(
    (key) => new Promise((resolve) => runs.push({ key, release: resolve })),
  );
  return { runs, request };
}

describe("createKeyedQueue", () => {
  it("gộp các yêu cầu tới trong lúc một lượt đang chạy thành đúng một lượt sau đó", async () => {
    const { runs, request } = createHeldRuns();

    void request("phong-1");
    await settle();
    const later = [request("phong-1"), request("phong-1"), request("phong-1")];
    await settle();
    expect(runs).toHaveLength(1);

    runs[0]?.release();
    await settle();
    expect(runs).toHaveLength(2);

    runs[1]?.release();
    await Promise.all(later);
    expect(runs).toHaveLength(2);
  });

  it("yêu cầu tới sau khi lượt chờ đã bắt đầu được chạy thêm, không mất trạng thái mới", async () => {
    const { runs, request } = createHeldRuns();

    void request("phong-1");
    await settle();
    void request("phong-1");
    runs[0]?.release();
    await settle();

    runs[1]?.release();
    await settle();
    expect(runs).toHaveLength(2);

    void request("phong-1");
    await settle();
    expect(runs).toHaveLength(3);
  });

  it("khóa khác nhau chạy song song", async () => {
    const { runs, request } = createHeldRuns();

    void request("phong-1");
    void request("phong-2");
    await settle();

    expect(runs.map((run) => run.key)).toEqual(["phong-1", "phong-2"]);
  });
});
