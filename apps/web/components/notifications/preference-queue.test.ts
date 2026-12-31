import { describe, expect, it } from "vitest";

import { createPreferenceQueue, type PreferenceUpdate } from "./preference-queue";

interface PendingSave {
  readonly channels: readonly string[];
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

function setup() {
  const saves: PendingSave[] = [];
  const updates: PreferenceUpdate[] = [];
  const queue = createPreferenceQueue({
    save: (_group, channels) =>
      new Promise((resolve, reject) => {
        saves.push({ channels, resolve: () => resolve(channels), reject });
      }),
    onChange: (_group, update) => updates.push(update),
  });
  queue.load("DEADLINE", ["IN_APP"]);
  return { queue, saves, updates };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createPreferenceQueue", () => {
  it("bấm nhanh nhiều lần chỉ ghi lần lượt và kết thúc ở lựa chọn cuối", async () => {
    const { queue, saves, updates } = setup();
    void queue.toggle("DEADLINE", "EMAIL", true);
    void queue.toggle("DEADLINE", "EMAIL", false);
    const done = queue.toggle("DEADLINE", "WEB_PUSH", true);
    expect(saves).toHaveLength(1);

    saves[0]!.resolve();
    await tick();
    expect(saves).toHaveLength(2);
    expect(saves[1]!.channels).toEqual(["IN_APP", "WEB_PUSH"]);

    saves[1]!.resolve();
    await done;
    expect(updates.at(-1)).toEqual({ channels: ["IN_APP", "WEB_PUSH"], status: "saved" });
    expect(updates.filter((update) => update.status === "saved")).toHaveLength(1);
  });

  it("lỗi thì trở về giá trị máy chủ đã xác nhận gần nhất", async () => {
    const { queue, saves, updates } = setup();
    const first = queue.toggle("DEADLINE", "EMAIL", true);
    saves[0]!.resolve();
    await first;

    const second = queue.toggle("DEADLINE", "EMAIL", false);
    const failure = new Error("mất mạng");
    saves[1]!.reject(failure);
    await second;
    expect(updates.at(-1)).toEqual({
      channels: ["IN_APP", "EMAIL"],
      status: "error",
      error: failure,
    });
  });

  it("lượt cũ lỗi nhưng đã có lựa chọn mới thì ghi tiếp, không báo lỗi", async () => {
    const { queue, saves, updates } = setup();
    void queue.toggle("DEADLINE", "EMAIL", true);
    const done = queue.toggle("DEADLINE", "WEB_PUSH", true);
    saves[0]!.reject(new Error("mất mạng"));
    await tick();
    expect(saves[1]!.channels).toEqual(["IN_APP", "EMAIL", "WEB_PUSH"]);
    saves[1]!.resolve();
    await done;
    expect(updates.some((update) => update.status === "error")).toBe(false);
  });
});
