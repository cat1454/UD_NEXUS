export type ConflictKind = "SAME_FACULTY" | "SUPERVISOR" | "OTHER";
export interface JudgeConflict {
  readonly teamId?: string | null;
  readonly faculty?: string | null;
  readonly kind: ConflictKind;
  readonly reason: string;
}

export const conflictKindLabels: Record<ConflictKind, string> = {
  SAME_FACULTY: "Cùng khoa / đơn vị",
  SUPERVISOR: "Giảng viên hướng dẫn / cố vấn",
  OTHER: "Xung đột lợi ích khác",
};

export function normalizeConflict(value: JudgeConflict): JudgeConflict {
  return {
    teamId: value.teamId?.trim() || null,
    faculty: value.faculty?.trim() || null,
    kind: value.kind,
    reason: value.reason.trim(),
  };
}

export function validateConflict(value: JudgeConflict): string | null {
  const item = normalizeConflict(value);
  if (!item.teamId && !item.faculty) return "Chọn đội hoặc nhập khoa / đơn vị.";
  if (item.faculty && item.faculty.length > 150) return "Khoa / đơn vị tối đa 150 ký tự.";
  if (!item.reason) return "Nhập lý do xung đột.";
  return null;
}

function key(value: JudgeConflict): string {
  const item = normalizeConflict(value);
  return JSON.stringify([item.teamId, item.faculty, item.kind, item.reason]);
}

export function hasDuplicateConflict(
  items: readonly JudgeConflict[],
  candidate: JudgeConflict,
): boolean {
  return items.some((item) => key(item) === key(candidate));
}

export function hasUnsavedChanges(
  saved: readonly JudgeConflict[],
  draft: readonly JudgeConflict[],
): boolean {
  return (
    JSON.stringify([...new Set(saved.map(key))].sort()) !==
    JSON.stringify([...new Set(draft.map(key))].sort())
  );
}

export function needsQt9Confirmation(
  saved: readonly JudgeConflict[],
  draft: readonly JudgeConflict[],
): boolean {
  return hasUnsavedChanges(saved, draft) && (saved.length > 0 || draft.length > 0);
}
