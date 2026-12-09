import { describe, expect, it, vi } from "vitest";

import type { Logger } from "./logger";
import { runStartupSweeps } from "./startup-sweep";

function recordingLogger(): Logger & { errors: string[] } {
  const errors: string[] = [];
  return { errors, info: () => {}, error: (message) => errors.push(message) };
}

describe("runStartupSweeps", () => {
  it("chạy lần lượt và báo số job đã hẹn lại", async () => {
    const order: string[] = [];
    const sweep = (name: string, scheduled: number) => ({
      name,
      run: () => {
        order.push(name);
        return Promise.resolve(scheduled);
      },
    });
    const reports = await runStartupSweeps([sweep("a", 2), sweep("b", 0)], recordingLogger());

    expect(order).toEqual(["a", "b"]);
    expect(reports).toEqual([
      { name: "a", status: "OK", scheduled: 2 },
      { name: "b", status: "OK", scheduled: 0 },
    ]);
  });

  it("một quét bù lỗi thì ghi log và vẫn chạy quét bù sau", async () => {
    const failure = new Error("CSDL chưa sẵn sàng");
    const after = vi.fn(() => Promise.resolve(1));
    const logger = recordingLogger();

    const reports = await runStartupSweeps(
      [
        { name: "hong", run: async () => Promise.reject(failure) },
        { name: "sau", run: after },
      ],
      logger,
    );

    expect(after).toHaveBeenCalledOnce();
    expect(reports).toEqual([
      { name: "hong", status: "FAILED", error: failure },
      { name: "sau", status: "OK", scheduled: 1 },
    ]);
    expect(logger.errors).toEqual([expect.stringContaining('"hong"')]);
  });

  it("không có quét bù nào thì trả danh sách rỗng", async () => {
    await expect(runStartupSweeps([], recordingLogger())).resolves.toEqual([]);
  });
});
