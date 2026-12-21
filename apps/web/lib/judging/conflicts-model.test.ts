import { describe, expect, it } from "vitest";
import {
  conflictKindLabels,
  hasDuplicateConflict,
  hasUnsavedChanges,
  needsQt9Confirmation,
  normalizeConflict,
  validateConflict,
} from "./conflicts-model";

const item = { teamId: "team-1", faculty: null, kind: "OTHER" as const, reason: "Liên quan" };
describe("judge conflicts model", () => {
  it("maps every kind to a Vietnamese label", () => {
    expect(Object.values(conflictKindLabels)).toEqual([
      "Cùng khoa / đơn vị",
      "Giảng viên hướng dẫn / cố vấn",
      "Xung đột lợi ích khác",
    ]);
  });
  it("validates target, faculty length and reason", () => {
    expect(validateConflict({ ...item, teamId: null })).toBeTruthy();
    expect(validateConflict({ ...item, faculty: "x".repeat(151) })).toBeTruthy();
    expect(validateConflict({ ...item, reason: "  " })).toBeTruthy();
    expect(validateConflict({ ...item, faculty: " Khoa A " })).toBeNull();
  });
  it("normalizes and detects duplicate declarations", () => {
    expect(normalizeConflict({ ...item, reason: " Liên quan " }).reason).toBe("Liên quan");
    expect(hasDuplicateConflict([item], { ...item, reason: " Liên quan " })).toBe(true);
    expect(hasDuplicateConflict([item], { ...item, reason: "liên quan" })).toBe(false);
  });
  it("compares declarations without depending on order", () => {
    const other = { ...item, reason: "Khác" };
    expect(hasUnsavedChanges([item, other], [other, item])).toBe(false);
    expect(hasUnsavedChanges([item], [])).toBe(true);
  });
  it("requires QT9 confirmation for changed nonempty declarations", () => {
    expect(needsQt9Confirmation([], [item])).toBe(true);
    expect(needsQt9Confirmation([item], [])).toBe(true);
    expect(needsQt9Confirmation([], [])).toBe(false);
    expect(needsQt9Confirmation([item], [item])).toBe(false);
  });
});
