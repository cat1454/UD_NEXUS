import { describe, expect, it } from "vitest";

import { isTypingElsewhere, samplePoints } from "./dock-cover";

const VIEWPORT = { width: 1280, height: 800 };

describe("samplePoints", () => {
  it("lấy mẫu trên phần còn nhìn thấy của phần tử", () => {
    const points = samplePoints({ left: 1180, top: 700, right: 1380, bottom: 900 }, VIEWPORT);
    expect(points[0]).toEqual({ x: 1230, y: 750 });
    expect(points.every((point) => point.x < 1280 && point.y < 800)).toBe(true);
  });

  it("phần tử nằm ngoài màn hình thì không có điểm nào", () => {
    expect(samplePoints({ left: 0, top: 900, right: 100, bottom: 950 }, VIEWPORT)).toEqual([]);
  });
});

function fakeActive(opts: { dockKey?: string; typing: boolean }): Element {
  const dock = opts.dockKey === undefined ? null : { dataset: { dockKey: opts.dockKey } };
  return {
    closest: (selector: string) => (selector === "[data-dock-key]" ? dock : null),
    matches: () => opts.typing,
  } as unknown as Element;
}

describe("isTypingElsewhere", () => {
  it("ô nhập ngoài khung chat thì trả true", () => {
    expect(isTypingElsewhere(fakeActive({ typing: true }), "dock-a")).toBe(true);
  });

  it("ô nhập trong khung chat khác thì trả true", () => {
    expect(isTypingElsewhere(fakeActive({ dockKey: "dock-b", typing: true }), "dock-a")).toBe(true);
  });

  it("ô nhập trong chính khung đó thì trả false", () => {
    expect(isTypingElsewhere(fakeActive({ dockKey: "dock-a", typing: true }), "dock-a")).toBe(
      false,
    );
  });

  it("nút bấm ngoài khung chat thì trả false", () => {
    expect(isTypingElsewhere(fakeActive({ typing: false }), "dock-a")).toBe(false);
  });

  it("null thì trả false", () => {
    expect(isTypingElsewhere(null, "dock-a")).toBe(false);
  });
});
