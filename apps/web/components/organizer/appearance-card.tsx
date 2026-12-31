"use client";
// Mục "Giao diện" ở trang quản trị cuộc thi (SC-24): Ban tổ chức chọn màu, tải logo, chọn hoặc tải hình cho
// giải thưởng. Phần xem trước dùng đúng các khối mà sinh viên thấy.
import { useId, useState } from "react";

import { CompetitionLogo } from "@/components/competitions/competition-logo";
import { PrizeEmblem } from "@/components/competitions/prize-emblem";
import { StageBackdrop } from "@/components/competitions/stage-backdrop";
import { Button, Card } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { competitionStage } from "@/lib/competition-color";
import {
  APPEARANCE_ASSET_URLS,
  type AppearanceAsset,
  type CompetitionAppearance,
  type PrizeEmblem as PrizeEmblemKind,
} from "@/lib/competitions/appearance";
import { shrinkPhoto } from "@/lib/uploads/shrink-photo";
import {
  deleteAppearanceAsset,
  updateCompetitionAppearance,
  uploadAppearanceAsset,
} from "@/lib/organizer/workspace-api";

const PALETTE = [
  { value: "#0155ae", label: "Xanh dương" },
  { value: "#0a4572", label: "Xanh hải quân" },
  { value: "#0f766e", label: "Xanh ngọc" },
  { value: "#15803d", label: "Xanh lá" },
  { value: "#b91c1c", label: "Đỏ" },
  { value: "#c2410c", label: "Cam đất" },
  { value: "#f6ce2e", label: "Vàng" },
  { value: "#9d174d", label: "Hồng đậm" },
  { value: "#1f2937", label: "Xám than" },
] as const;

const EMBLEMS: readonly { readonly value: PrizeEmblemKind; readonly label: string }[] = [
  { value: "NONE", label: "Không dùng hình" },
  { value: "MEDAL", label: "Huy chương" },
  { value: "CUP", label: "Cúp" },
];

const ASSET_LABELS: Record<AppearanceAsset, string> = {
  logo: "logo",
  "prize-image": "hình giải thưởng",
  "results-background": "ảnh nền trang kết quả",
};

export interface AppearanceCardProps {
  readonly competition: {
    readonly id: string;
    readonly slug: string;
    readonly title: string;
    readonly status: string;
    readonly appearance: CompetitionAppearance;
  };
  readonly saving: boolean;
  /** Chạy thao tác và hiện thông báo chung của trang; trả `true` khi thành công. */
  readonly run: (operation: () => Promise<unknown>, message: string) => Promise<boolean>;
  readonly onChange: (appearance: CompetitionAppearance) => void;
}

export function AppearanceCard({ competition, saving, run, onChange }: AppearanceCardProps) {
  const { id, slug, title, appearance } = competition;
  const [themeColor, setThemeColor] = useState(appearance.themeColor);
  const [prizeEmblem, setPrizeEmblem] = useState(appearance.prizeEmblem);
  const name = useId();
  const isEditable = competition.status !== "ARCHIVED";
  const isDirty = themeColor !== appearance.themeColor || prizeEmblem !== appearance.prizeEmblem;
  const preview = { ...appearance, themeColor, prizeEmblem };
  const isCustom = themeColor !== null && !PALETTE.some(({ value }) => value === themeColor);

  const save = () =>
    run(async () => {
      const saved = await updateCompetitionAppearance(id, { themeColor, prizeEmblem });
      onChange(saved);
    }, "Đã lưu giao diện cuộc thi.");
  const upload = (asset: AppearanceAsset, file: File) =>
    run(async () => {
      // Bản thiết kế xuất ra thường rất nặng; logo và hình giải giữ nguyên tệp vì cần nền trong suốt.
      const ready = asset === "results-background" ? await shrinkPhoto(file) : file;
      onChange(await uploadAppearanceAsset(id, asset, ready));
    }, `Đã tải ${ASSET_LABELS[asset]} lên.`);
  const remove = (asset: AppearanceAsset) =>
    run(async () => {
      await deleteAppearanceAsset(id, asset);
      onChange({ ...appearance, [APPEARANCE_ASSET_URLS[asset]]: null });
    }, `Đã gỡ ${ASSET_LABELS[asset]}.`);

  return (
    <Card
      title="Giao diện"
      headingLevel={2}
      description="Màu, logo, hình giải thưởng và ảnh nền kết quả của riêng cuộc thi này, dùng ở danh sách, trang chi tiết và trang kết quả."
    >
      <div className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {isEditable ? (
          <div className="flex min-w-0 flex-col gap-7">
            <fieldset className="flex min-w-0 flex-col gap-3">
              <legend className="mb-3 text-base font-semibold text-text">Màu cuộc thi</legend>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={themeColor === null}
                  onClick={() => setThemeColor(null)}
                  className={cx(
                    "min-h-touch rounded-md border px-3 text-sm font-medium text-text",
                    themeColor === null
                      ? "border-primary bg-primary-soft"
                      : "border-border-control",
                  )}
                >
                  Màu mặc định
                </button>
                {PALETTE.map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    aria-label={label}
                    aria-pressed={themeColor === value}
                    title={label}
                    onClick={() => setThemeColor(value)}
                    className={cx(
                      "size-11 rounded-md border border-border-control",
                      themeColor === value && "ring-2 ring-text ring-offset-2",
                    )}
                    style={{ backgroundColor: value }}
                  />
                ))}
              </div>
              <label className="flex w-fit items-center gap-3 text-sm font-medium text-text">
                <input
                  type="color"
                  value={themeColor ?? "#0155ae"}
                  onChange={(event) => setThemeColor(event.target.value)}
                  className="h-11 w-16 cursor-pointer rounded-md border border-border-control bg-surface p-1"
                />
                Màu khác{isCustom ? ` (${themeColor})` : ""}
              </label>
            </fieldset>

            <fieldset className="flex min-w-0 flex-col">
              <legend className="mb-1 text-base font-semibold text-text">Hình giải thưởng</legend>
              {EMBLEMS.map(({ value, label }) => (
                <label key={value} className="flex min-h-touch items-center gap-3 text-base">
                  <input
                    type="radio"
                    name={name}
                    value={value}
                    checked={prizeEmblem === value}
                    onChange={() => setPrizeEmblem(value)}
                    className="size-5"
                  />
                  {label}
                </label>
              ))}
            </fieldset>

            <Button
              onClick={() => void save()}
              loading={saving}
              disabledReason={isDirty ? undefined : "Chưa đổi màu hay hình giải thưởng."}
              className="w-fit"
            >
              Lưu giao diện
            </Button>

            <AssetField
              label="Logo cuộc thi"
              hint="Ảnh vuông, PNG, JPEG hoặc WebP tối đa 5 MB."
              asset="logo"
              hasImage={appearance.logoUrl !== null}
              saving={saving}
              onUpload={upload}
              onRemove={remove}
            />
            <AssetField
              label="Hình giải thưởng tự tải"
              hint="Ảnh huy chương hoặc cúp thật, nền trong suốt. Có ảnh này thì dùng thay hình ở trên."
              asset="prize-image"
              hasImage={appearance.prizeImageUrl !== null}
              saving={saving}
              onUpload={upload}
              onRemove={remove}
            />
            <AssetField
              label="Ảnh nền trang kết quả"
              hint="Ảnh ngang tự thiết kế, khoảng 1920 × 800, không có chữ. Trang phủ một lớp tối lên ảnh để tên đội dễ đọc. Chưa có ảnh thì dùng nền theo màu cuộc thi."
              asset="results-background"
              hasImage={appearance.resultsBackgroundUrl !== null}
              saving={saving}
              onUpload={upload}
              onRemove={remove}
            />
          </div>
        ) : (
          <p className="text-muted">Cuộc thi đã lưu trữ nên không đổi giao diện.</p>
        )}

        <div aria-label="Xem trước giao diện" role="group" className="flex min-w-0 flex-col gap-3">
          <p className="text-base font-semibold text-text">Xem trước</p>
          <div
            className="relative isolate flex min-w-0 flex-col gap-5 overflow-hidden rounded-xl p-5"
            style={competitionStage(id, themeColor)}
          >
            <StageBackdrop id={id} themeColor={themeColor} url={appearance.resultsBackgroundUrl} />
            <CompetitionLogo id={id} title={title} slug={slug} appearance={preview} />
            <p className="text-xl leading-snug font-bold [overflow-wrap:anywhere]">{title}</p>
            <div className="flex items-end justify-between gap-4">
              <p>
                <span className="block text-base font-semibold text-(--stage-accent)">
                  Giải Nhất
                </span>
                <span className="block text-2xl font-bold">Tên đội thắng</span>
              </p>
              <PrizeEmblem appearance={preview} medal="GOLD" className="w-20" />
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}

function AssetField({
  label,
  hint,
  asset,
  hasImage,
  saving,
  onUpload,
  onRemove,
}: {
  readonly label: string;
  readonly hint: string;
  readonly asset: AppearanceAsset;
  readonly hasImage: boolean;
  readonly saving: boolean;
  readonly onUpload: (asset: AppearanceAsset, file: File) => Promise<boolean>;
  readonly onRemove: (asset: AppearanceAsset) => Promise<boolean>;
}) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [revision, setRevision] = useState(0);
  return (
    <form
      className="flex min-w-0 flex-col gap-2 border-t border-border pt-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (file === null) return;
        void onUpload(asset, file).then((isDone) => {
          if (!isDone) return;
          setFile(null);
          setRevision((value) => value + 1);
        });
      }}
    >
      <label htmlFor={id} className="text-base font-semibold text-text">
        {label}
      </label>
      <p id={`${id}-hint`} className="text-sm text-muted">
        {hint}
      </p>
      <input
        key={revision}
        id={id}
        aria-describedby={`${id}-hint`}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface p-2 text-base"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          variant="secondary"
          loading={saving}
          disabledReason={file === null ? "Chọn ảnh trước khi tải lên." : undefined}
        >
          {hasImage ? "Thay ảnh" : "Tải ảnh lên"}
        </Button>
        {hasImage && (
          <Button
            variant="secondary"
            className="text-danger"
            disabledReason={saving ? "Đang xử lý" : undefined}
            onClick={() => void onRemove(asset)}
          >
            Gỡ ảnh
          </Button>
        )}
      </div>
    </form>
  );
}
