// Màu riêng của từng cuộc thi (design-system.md §13). Ban tổ chức chọn màu ở trang quản trị; chưa chọn thì
// màu mặc định tính từ id để cùng cuộc thi luôn cùng màu. Màu chỉ để nhận mặt nhanh, tên luôn đi kèm.
import type { CSSProperties } from "react";

const HUE_STEPS = 24;
const HUE_DEGREES = 360 / HUE_STEPS;
/** Hai độ đậm; chữ trắng đạt ít nhất 4,5:1 ở mọi sắc độ (xem competition-color.test.ts). */
const LIGHTNESS = [0.41, 0.5] as const;
const CHROMA = 0.13;
const WHITE = "#ffffff";
const BLACK = "#000000";
const MIN_TEXT_CONTRAST = 4.5;

export interface CompetitionColorParts {
  readonly lightness: number;
  readonly chroma: number;
  readonly hue: number;
}

function hashId(id: string): number {
  // FNV-1a 32 bit, thêm bước trộn cuối vì UUID v7 tạo gần nhau chỉ khác vài ký tự.
  let hash = 0x811c9dc5;
  for (let index = 0; index < id.length; index += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(index), 0x01000193);
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  return (hash ^ (hash >>> 16)) >>> 0;
}

export function competitionColorParts(id: string): CompetitionColorParts {
  const slot = hashId(id) % (HUE_STEPS * LIGHTNESS.length);
  return {
    lightness: LIGHTNESS[Math.floor(slot / HUE_STEPS)] ?? LIGHTNESS[0],
    chroma: CHROMA,
    hue: (slot % HUE_STEPS) * HUE_DEGREES,
  };
}

function isHexColor(value: string | null | undefined): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

/** Màu Ban tổ chức chọn, hoặc màu mặc định theo id. */
export function competitionColor(id: string, themeColor?: string | null): string {
  if (isHexColor(themeColor)) return themeColor;
  const { lightness, chroma, hue } = competitionColorParts(id);
  return `oklch(${lightness} ${chroma} ${hue})`;
}

function linearRgb(hex: string): readonly number[] {
  return [1, 3, 5].map((start) => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
}

/** Tương phản WCAG giữa một màu #rrggbb và chữ trắng. */
export function contrastWithWhite(hex: string): number {
  const [red = 0, green = 0, blue = 0] = linearRgb(hex);
  return 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05);
}

/** Chữ trên nền màu của cuộc thi: trắng khi đủ tương phản, không thì đen (một trong hai luôn đạt 4,5:1). */
export function competitionInk(themeColor?: string | null): string {
  if (!isHexColor(themeColor)) return WHITE;
  return contrastWithWhite(themeColor) >= MIN_TEXT_CONTRAST ? WHITE : BLACK;
}

/** Nền, chữ và viền focus cho một khối mang màu cuộc thi. */
export function competitionSurface(id: string, themeColor?: string | null): CSSProperties {
  const color = competitionInk(themeColor);
  return {
    backgroundColor: competitionColor(id, themeColor),
    color,
    "--color-focus": color,
  } as CSSProperties;
}

/** Đổi #rrggbb sang OKLCH để pha các sắc tối cùng tông. */
function hexToParts(hex: string): CompetitionColorParts {
  const [red = 0, green = 0, blue = 0] = linearRgb(hex);
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    lightness: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    chroma: Math.hypot(a, b),
    hue: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
  };
}

/** Vàng và vàng chanh pha tối đều thành xanh rêu: kéo vàng về sắc đồng, vàng chanh về xanh lá đậm. */
function stageHue(hue: number): number {
  if (hue >= 80 && hue < 105) return 76;
  if (hue >= 105 && hue < 140) return 150;
  return hue;
}

/** Lớp phủ trên ảnh nền: đủ tối để chữ đạt 4,5:1 kể cả khi ảnh trắng. */
export const STAGE_SCRIM_ALPHA = { text: 0.88, far: 0.74 } as const;

export interface CompetitionStageParts {
  readonly base: CompetitionColorParts;
  readonly mid: CompetitionColorParts;
  readonly glow: CompetitionColorParts;
  readonly accent: CompetitionColorParts;
}

/** Bốn sắc của nền sân khấu: nền gần đen, vùng chuyển, vùng sáng và màu nhấn cho chữ. */
export function competitionStageParts(
  id: string,
  themeColor?: string | null,
): CompetitionStageParts {
  const source = isHexColor(themeColor) ? hexToParts(themeColor) : competitionColorParts(id);
  const chroma = Math.min(source.chroma, 0.16);
  const hue = stageHue(source.hue);
  return {
    base: { lightness: 0.17, chroma: chroma * 0.15, hue },
    mid: { lightness: 0.26, chroma: chroma * 0.32, hue },
    glow: { lightness: 0.41, chroma: chroma * 0.6, hue },
    accent: { lightness: 0.87, chroma: Math.min(chroma, 0.11), hue: source.hue },
  };
}

const toCss = ({ lightness, chroma, hue }: CompetitionColorParts) =>
  `oklch(${lightness} ${chroma.toFixed(3)} ${hue.toFixed(1)})`;

/**
 * Nền tôn vinh cho mảng lớn: tối, ngả màu cuộc thi, có một vùng sáng phía trên như đèn sân khấu.
 * `isFullBleed` tràn hết bề ngang bằng border-image nên không tạo thanh cuộn ngang.
 */
export function competitionStage(
  id: string,
  themeColor?: string | null,
  { isFullBleed = false }: { readonly isFullBleed?: boolean } = {},
): CSSProperties {
  const { base, mid, glow, accent } = competitionStageParts(id, themeColor);
  const size = isFullBleed ? "62rem 36rem at calc(50% + 15rem) 0%" : "90% 130% at 72% 0%";
  const light = `radial-gradient(${size}, ${toCss(glow)}, ${toCss(mid)} 48%, ${toCss(base)})`;
  const image: CSSProperties = isFullBleed
    ? { borderImage: `${light} fill 0 / 0 / 0 100vmax` }
    : { backgroundImage: light };
  return {
    ...image,
    backgroundColor: toCss(base),
    color: WHITE,
    "--color-focus": WHITE,
    "--stage-accent": toCss(accent),
  } as CSSProperties;
}

/** Ảnh nền của Ban tổ chức dưới lớp phủ tối, đậm hơn ở phía chữ. */
export function stageBackdropImage(
  id: string,
  themeColor: string | null | undefined,
  url: string,
): string {
  const { lightness, chroma, hue } = competitionStageParts(id, themeColor).base;
  const scrim = (alpha: number) =>
    `oklch(${lightness} ${chroma.toFixed(3)} ${hue.toFixed(1)} / ${alpha})`;
  return `linear-gradient(90deg, ${scrim(STAGE_SCRIM_ALPHA.text)}, ${scrim(STAGE_SCRIM_ALPHA.far)}), url("${url}")`;
}

/** Chữ viết tắt khi chưa có logo: chữ cái đầu của ba từ đầu tiên, bỏ số và dấu câu. */
export function competitionInitials(title: string): string {
  const words = title.match(/\p{L}+/gu) ?? [];
  return words
    .slice(0, 3)
    .map((word) => word.charAt(0).toLocaleUpperCase("vi"))
    .join("");
}
