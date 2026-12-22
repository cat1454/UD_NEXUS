// Nhớ danh sách tệp ở lần kiểm tra tiền nộp gần nhất để biết kết quả đó còn đúng không.
import type { SubmissionFileItem } from "@/lib/submissions/api-client";
import { buildFilesSignature } from "@/lib/submissions/workspace-model";

type Files = readonly SubmissionFileItem[];

export interface PreflightCheckStart {
  readonly signature: string;
  readonly mutations: number;
}

export interface PreflightFiles {
  /** Số lần tải lên hoặc xóa tệp thành công, dùng để bỏ qua phản hồi cũ. */
  readonly mutationCount: () => number;
  readonly markMutated: () => void;
  readonly hasChecked: () => boolean;
  readonly isOutdated: (files: Files) => boolean;
  readonly beginCheck: (files: Files) => PreflightCheckStart;
  /** Ghi nhận lần kiểm tra vừa xong; trả `true` nếu tệp đã đổi trong lúc chờ kết quả. */
  readonly completeCheck: (start: PreflightCheckStart, currentFiles: Files) => boolean;
}

export function createPreflightFiles(): PreflightFiles {
  let checkedSignature: string | null = null;
  let mutations = 0;

  return {
    mutationCount: () => mutations,
    markMutated: () => {
      mutations += 1;
    },
    hasChecked: () => checkedSignature !== null,
    isOutdated: (files) =>
      checkedSignature !== null && buildFilesSignature(files) !== checkedSignature,
    beginCheck: (files) => ({ signature: buildFilesSignature(files), mutations }),
    completeCheck: (start, currentFiles) => {
      checkedSignature = start.signature;
      return mutations !== start.mutations || buildFilesSignature(currentFiles) !== start.signature;
    },
  };
}
