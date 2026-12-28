import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  competitionColor,
  competitionColorParts,
  competitionInitials,
  competitionInk,
  STAGE_SCRIM_ALPHA,
  competitionStageParts,
  contrastWithWhite,
} from "./competition-color";

/** Độ chói tương đối WCAG của một màu OKLCH, cắt về gam sRGB. */
function luminance({ lightness, chroma, hue }: ReturnType<typeof competitionColorParts>): number {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  const red = clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const green = clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const blue = clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

describe("màu riêng của cuộc thi", () => {
  it("cùng một cuộc thi luôn ra cùng một màu", () => {
    const id = "019b1000-0000-7000-8000-000000000301";
    expect(competitionColor(id)).toBe(competitionColor(id));
  });

  it("các mã liền nhau trải ra nhiều màu", () => {
    const colors = Array.from({ length: 48 }, (_, index) =>
      competitionColor(`019b1000-0000-7000-8000-${String(index).padStart(12, "0")}`),
    );
    expect(new Set(colors).size).toBeGreaterThan(20);
  });

  it("chữ trắng đạt tương phản 4,5:1 trên mọi màu", () => {
    for (let index = 0; index < 1000; index += 1) {
      const contrast = 1.05 / (luminance(competitionColorParts(randomUUID())) + 0.05);
      expect(contrast).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("nền sân khấu", () => {
  it("chữ trắng và chữ nhấn đạt 4,5:1 ngay cả ở vùng sáng nhất, với mọi màu", () => {
    for (let index = 0; index < 4096; index += 1) {
      const hex = `#${[index >> 8, (index >> 4) & 15, index & 15].map((part) => part.toString(16).repeat(2)).join("")}`;
      const { base, mid, glow, accent } = competitionStageParts("a", hex);
      for (const background of [base, mid, glow].map(luminance)) {
        expect(1.05 / (background + 0.05)).toBeGreaterThanOrEqual(4.5);
        expect((luminance(accent) + 0.05) / (background + 0.05)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("trên ảnh nền trắng, lớp phủ vẫn đủ tối cho chữ trắng và chữ nhấn", () => {
    const encode = (value: number) =>
      value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
    const decode = (value: number) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    for (const hex of ["#f6ce2e", "#0155ae", "#b91c1c", "#15803d", "#ffffff", "#ff00ff"]) {
      const { base, accent } = competitionStageParts("a", hex);
      const alpha = STAGE_SCRIM_ALPHA.far;
      const background = decode(encode(luminance(base)) * alpha + (1 - alpha));
      expect((luminance(accent) + 0.05) / (background + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("giữ tông của màu đã chọn; vàng pha tối thành sắc đồng thay vì xanh rêu", () => {
    expect(Math.round(competitionStageParts("a", "#0155ae").glow.hue)).toBeCloseTo(256, -1);
    expect(competitionStageParts("a", "#f6ce2e").glow.hue).toBe(76);
    expect(competitionStageParts("a", "#84cc16").glow.hue).toBe(150);
  });
});

describe("màu Ban tổ chức chọn", () => {
  it("thay màu mặc định; giá trị hỏng thì quay về mặc định", () => {
    expect(competitionColor("a", "#0f766e")).toBe("#0f766e");
    expect(competitionColor("a", "red;")).toBe(competitionColor("a"));
  });

  it("chữ trên nền luôn đạt 4,5:1 với mọi màu", () => {
    for (let index = 0; index < 4096; index += 1) {
      const hex = `#${[index >> 8, (index >> 4) & 15, index & 15].map((part) => part.toString(16).repeat(2)).join("")}`;
      const white = contrastWithWhite(hex);
      const contrast = competitionInk(hex) === "#ffffff" ? white : 21 / white;
      expect(contrast).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("chữ viết tắt", () => {
  it("viết tắt ba từ đầu, bỏ số và dấu câu, giữ dấu tiếng Việt", () => {
    expect(competitionInitials("Đổi mới — Sáng tạo 2027")).toBe("ĐMS");
    expect(competitionInitials("2027")).toBe("");
  });
});
