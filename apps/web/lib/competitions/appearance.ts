// Giao diện riêng của từng cuộc thi do Ban tổ chức chọn (design-system.md §13): màu, logo, hình giải
// thưởng, ảnh nền trang kết quả.
import { z } from "zod";

import { fileVersion } from "@/lib/uploads/file-version";

export const PRIZE_EMBLEMS = ["NONE", "MEDAL", "CUP"] as const;
export type PrizeEmblem = (typeof PRIZE_EMBLEMS)[number];

export const APPEARANCE_ASSETS = ["logo", "prize-image", "results-background"] as const;
export type AppearanceAsset = (typeof APPEARANCE_ASSETS)[number];

/** Cột CSDL giữ khóa tệp của từng loại ảnh. */
export const APPEARANCE_ASSET_COLUMNS = {
  logo: "logoFileKey",
  "prize-image": "prizeImageFileKey",
  "results-background": "resultsBackgroundFileKey",
} as const satisfies Record<AppearanceAsset, string>;

/** Trường địa chỉ ảnh tương ứng trong phản hồi. */
export const APPEARANCE_ASSET_URLS = {
  logo: "logoUrl",
  "prize-image": "prizeImageUrl",
  "results-background": "resultsBackgroundUrl",
} as const satisfies Record<AppearanceAsset, string>;

export const themeColorSchema = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i, "Màu phải có dạng #rrggbb.")
  .transform((value) => value.toLowerCase());

export const competitionAppearanceSchema = z.object({
  themeColor: z.string().nullable(),
  logoUrl: z.string().nullable(),
  prizeEmblem: z.enum(PRIZE_EMBLEMS),
  prizeImageUrl: z.string().nullable(),
  resultsBackgroundUrl: z.string().nullable(),
});
export type CompetitionAppearance = z.infer<typeof competitionAppearanceSchema>;

export const COMPETITION_APPEARANCE_SELECT = {
  themeColor: true,
  logoFileKey: true,
  prizeEmblem: true,
  prizeImageFileKey: true,
  resultsBackgroundFileKey: true,
} as const;

export interface CompetitionAppearanceRow {
  readonly slug: string;
  readonly themeColor?: string | null;
  readonly logoFileKey?: string | null;
  readonly prizeEmblem?: string | null;
  readonly prizeImageFileKey?: string | null;
  readonly resultsBackgroundFileKey?: string | null;
}

function assetUrl(slug: string, asset: AppearanceAsset, key: string | null | undefined) {
  if (!key?.trim()) return null;
  return `/api/v1/competitions/${encodeURIComponent(slug)}/appearance/${asset}?v=${fileVersion(key)}`;
}

export function competitionAppearance(row: CompetitionAppearanceRow): CompetitionAppearance {
  return {
    themeColor: row.themeColor ?? null,
    logoUrl: assetUrl(row.slug, "logo", row.logoFileKey),
    prizeEmblem: PRIZE_EMBLEMS.find((emblem) => emblem === row.prizeEmblem) ?? "NONE",
    prizeImageUrl: assetUrl(row.slug, "prize-image", row.prizeImageFileKey),
    resultsBackgroundUrl: assetUrl(row.slug, "results-background", row.resultsBackgroundFileKey),
  };
}
