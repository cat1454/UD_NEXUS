import { describe, expect, it } from "vitest";

import {
  formatOrganizerDate,
  groupLabel,
  mergeExtensionCounts,
  ROUND_ACTION_LABELS,
  nextRoundStatus,
  organizerDateTimeLocal,
} from "./workspace-model";
import type { OrganizerCompetitionDetail } from "./workspace-api";

const detail: OrganizerCompetitionDetail = {
  id: "0194b4d2-8a4f-7b20-9a10-000000000101",
  slug: "demo",
  title: "Demo",
  template: "STANDARD",
  status: "PUBLISHED",
  field: null,
  registrationDeadline: "2026-12-31T00:00:00.000Z",
  teamSizeMin: 3,
  teamSizeMax: 5,
  minUniversities: 2,
  contactEmail: null,
  prizeStructure: null,
  eligibilitySummary: null,
  dropPrompt: null,
  dropQuestions: [],
  rulesFileUploaded: true,
  bannerUploaded: false,
  rounds: [
    {
      id: "0194b4d2-8a4f-7b20-9a10-000000000102",
      seq: 1,
      name: "Vòng một",
      status: "CLOSED",
      opensAt: "2026-12-01T00:00:00.000Z",
      deadlineAt: "2026-12-10T00:00:00.000Z",
      judgingDeadlineAt: null,
      mentoringEnabled: false,
      mentorSessionsPerTeam: null,
    },
  ],
  rubric: [],
  dropSchedule: [],
};

describe("organizer workspace model", () => {
  it("merges API-17 extension counts by round and leaves unknown counts unset", () => {
    expect(
      mergeExtensionCounts(detail, { rounds: [{ id: detail.rounds[0]!.id, extensionCount: 1 }] })
        .rounds[0]?.extensionCount,
    ).toBe(1);
    expect(mergeExtensionCounts(detail, { rounds: [] }).rounds[0]?.extensionCount).toBeUndefined();
  });

  it("maps only the supported next round transitions", () => {
    expect(nextRoundStatus("UPCOMING")).toBe("OPEN");
    expect(nextRoundStatus("CLOSED")).toBe("JUDGING");
    expect(nextRoundStatus("DONE")).toBeUndefined();
    expect(ROUND_ACTION_LABELS[nextRoundStatus("OPEN")!]).toBe("Đóng nhận bài");
  });

  it("labels API-89 groups and formats deadlines in Vietnam time", () => {
    expect(groupLabel("SUBMITTED")).toBe("Đã nộp hợp lệ");
    expect(formatOrganizerDate("2026-12-20T00:00:00.000Z")).toContain("07:00");
    expect(formatOrganizerDate(null)).toBe("Chưa có");
  });

  it("converts stored timestamps to GMT+7 local date-time input values", () => {
    expect(organizerDateTimeLocal("2026-12-20T00:00:00.000Z")).toBe("2026-12-20T07:00");
    expect(organizerDateTimeLocal("invalid")).toBe("");
  });
});
