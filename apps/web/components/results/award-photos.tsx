"use client";
// Ban tổ chức thêm ảnh cho từng đội đạt giải sau khi công bố (SC-29, API-226 đến API-228).
import { ImageUploadButtons } from "@/components/organizer/image-upload-buttons";
import { ErrorAlert } from "@/components/ui";
import {
  deleteAwardPhoto,
  listAwardPhotos,
  uploadAwardPhoto,
  type AwardPhotoItem,
} from "@/lib/results/photo-client";
import { shrinkPhoto } from "@/lib/uploads/shrink-photo";

import { resolveMedal } from "./outcome-logic";
import { TeamPhoto } from "./team-photo";
import { useLoaded } from "./use-loaded";

const MEDAL_ORDER = ["GOLD", "SILVER", "BRONZE", null];

/** Cùng thứ tự với trang công khai: giải cũ chưa lưu hạng thì suy từ tên giải. */
export function sortByMedal(items: readonly AwardPhotoItem[]): readonly AwardPhotoItem[] {
  const rank = (item: AwardPhotoItem) => MEDAL_ORDER.indexOf(resolveMedal(item));
  return [...items].sort((a, b) => rank(a) - rank(b));
}

const loadSortedPhotos = async (roundId: string) => sortByMedal(await listAwardPhotos(roundId));

export function AwardPhotos({ roundId }: { readonly roundId: string }) {
  const { data: items, setData: setItems, hasFailed, retry } = useLoaded(loadSortedPhotos, roundId);

  if (hasFailed) {
    return (
      <ErrorAlert
        title="Chưa tải được danh sách ảnh"
        message="Kết quả đã công bố không bị ảnh hưởng."
        hint="Kiểm tra kết nối mạng rồi thử lại."
        onRetry={retry}
      />
    );
  }
  if (items === null || items.length === 0) return null;

  const setPhoto = (resultId: string, photoUrl: string | null) =>
    setItems(
      (current) =>
        current?.map((item) => (item.resultId === resultId ? { ...item, photoUrl } : item)) ?? null,
    );

  return (
    <section aria-labelledby="award-photos-heading" className="mt-6">
      <h2 id="award-photos-heading" className="text-xl">
        Ảnh đội đạt giải
      </h2>
      <p className="mt-1 max-w-[70ch] text-muted">
        Ảnh hiện trên trang kết quả công khai sau khoảng một phút. Chỉ tải ảnh khi mọi người trong
        ảnh đã đồng ý cho đăng. Nên dùng ảnh ngang, vì ảnh được cắt theo khung 3:2.
      </p>
      <ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-surface px-4">
        {items.map(({ resultId, teamName, awardTitle, photoUrl }) => (
          <li key={resultId} className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-3 py-4">
            {photoUrl === null ? (
              <span className="flex aspect-3/2 w-36 shrink-0 items-center justify-center rounded-lg border border-dashed border-border-strong text-sm text-muted">
                Chưa có ảnh
              </span>
            ) : (
              <TeamPhoto teamName={teamName} photoUrl={photoUrl} className="w-36 shrink-0" />
            )}
            <div className="flex min-w-0 flex-1 basis-60 flex-col gap-2">
              <h3 className="flex min-w-0 flex-col text-base">
                <span className="text-sm font-normal text-muted">{awardTitle ?? "Đạt giải"}</span>
                <span className="font-semibold [overflow-wrap:anywhere]">{teamName}</span>
              </h3>
              <ImageUploadButtons
                noun="ảnh"
                ownerName={teamName}
                hasImage={photoUrl !== null}
                onUpload={async (file) =>
                  setPhoto(
                    resultId,
                    await uploadAwardPhoto(roundId, resultId, await shrinkPhoto(file)),
                  )
                }
                onRemove={async () => {
                  await deleteAwardPhoto(roundId, resultId);
                  setPhoto(resultId, null);
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
