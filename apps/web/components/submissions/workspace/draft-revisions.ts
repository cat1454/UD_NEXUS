// Theo dõi bản nháp đã sửa tới đâu, máy chủ đã lưu và bảo toàn tới đâu.

export interface DraftRevisions {
  /** Số thứ tự của lần sửa mới nhất. */
  readonly latest: () => number;
  readonly markEdited: () => void;
  /** Máy chủ đã lưu nội dung tới lần sửa này. */
  readonly markSaved: (revision: number) => void;
  /** Máy chủ giữ nội dung tới lần sửa này trong bản khôi phục, nhưng chưa phải bản nháp chính (409 VERSION_CONFLICT). */
  readonly markPreserved: (revision: number) => void;
  readonly reset: () => void;
  readonly hasUnsaved: () => boolean;
  /** Còn nội dung chỉ có trên trình duyệt, sẽ mất nếu bị ghi đè. */
  readonly hasUnpreserved: () => boolean;
  readonly isEditedSince: (revision: number) => boolean;
}

export function createDraftRevisions(): DraftRevisions {
  let edited = 0;
  let saved = 0;
  let preserved = 0;

  return {
    latest: () => edited,
    markEdited: () => {
      edited += 1;
    },
    markSaved: (revision) => {
      saved = Math.max(saved, revision);
      preserved = Math.max(preserved, revision);
    },
    markPreserved: (revision) => {
      preserved = Math.max(preserved, revision);
    },
    reset: () => {
      edited = 0;
      saved = 0;
      preserved = 0;
    },
    hasUnsaved: () => edited > saved,
    hasUnpreserved: () => edited > preserved,
    isEditedSince: (revision) => edited > revision,
  };
}
