// Nhận định đang viết dở của từng phiên, giữ trong trang để đổi phiên rồi quay lại không mất (SC-14).

export interface RegistrationDraft {
  readonly team: string;
  readonly axis: string;
  readonly second: string;
  readonly statement: string;
}

export type RegistrationDrafts = Readonly<Record<string, RegistrationDraft>>;

/** Ghi hoặc xóa (`null`) bản viết dở của đúng một phiên, không chạm phiên khác. */
export function withDraft(
  drafts: RegistrationDrafts,
  sessionId: string,
  draft: RegistrationDraft | null,
): RegistrationDrafts {
  if (draft !== null) return { ...drafts, [sessionId]: draft };
  if (!(sessionId in drafts)) return drafts;
  return Object.fromEntries(Object.entries(drafts).filter(([id]) => id !== sessionId));
}
