import { describe, expect, it } from "vitest";

import {
  dropScheduleBody,
  roundActionBlockedReason,
  rulesFileText,
  upcomingDropDates,
  formatOrganizerDate,
  groupLabel,
  mergeExtensionCounts,
  ROUND_ACTION_LABELS,
  nextRoundStatus,
  organizerDateTimeLocal,
  sessionsByDay,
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
  appearance: {
    themeColor: null,
    logoUrl: null,
    prizeEmblem: "NONE",
    prizeImageUrl: null,
    resultsBackgroundUrl: null,
  },
  rounds: [
    {
      id: "0194b4d2-8a4f-7b20-9a10-000000000102",
      seq: 1,
      name: "Vòng một",
      status: "CLOSED",
      opensAt: "2026-12-01T00:00:00.000Z",
      deadlineAt: "2026-12-10T00:00:00.000Z",
      judgingDeadlineAt: null,
      resultsPublishedAt: null,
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
    expect(formatOrganizerDate("2026-12-20T00:00:00.000Z")).toBe("07:00 20/12/2026");
    expect(formatOrganizerDate("2026-12-20T18:00:00.000Z", false)).toBe("21/12/2026");
    expect(formatOrganizerDate(null)).toBe("Chưa có");
  });

  it("converts stored timestamps to GMT+7 local date-time input values", () => {
    expect(organizerDateTimeLocal("2026-12-20T00:00:00.000Z")).toBe("2026-12-20T07:00");
    expect(organizerDateTimeLocal("invalid")).toBe("");
  });

  it("nêu lý do chưa chuyển được vòng theo giờ và trạng thái", () => {
    const base = detail.rounds[0]!;
    const opensAt = Date.parse(base.opensAt);
    const deadline = Date.parse(base.deadlineAt);
    const reason = (
      round: Partial<typeof base>,
      nowMs: number,
      competition: Partial<OrganizerCompetitionDetail> = {},
    ) => roundActionBlockedReason({ ...detail, ...competition }, { ...base, ...round }, nowMs);

    expect(reason({ status: "UPCOMING" }, opensAt - 1)).toContain("Mở được từ");
    expect(reason({ status: "UPCOMING" }, opensAt)).toBeUndefined();
    expect(reason({ status: "UPCOMING" }, opensAt, { status: "DRAFT" })).toContain(
      "chưa phát hành",
    );
    expect(reason({ status: "UPCOMING", seq: 2 }, opensAt)).toBe("Vòng 1 chưa kết thúc.");
    expect(reason({ status: "OPEN" }, deadline - 1)).toContain("Đóng được sau hạn nộp");
    expect(reason({ status: "OPEN" }, deadline)).toBeUndefined();
    expect(reason({ status: "JUDGING" }, deadline)).toContain("Công bố kết quả");
  });

  it("đổi ngày chọn thành phiên 20:00 giờ Việt Nam và chỉ sửa phiên sắp tới", () => {
    const { dropSchedule } = dropScheduleBody(["2027-01-05", "2027-01-02", "2027-01-05"]);
    expect(dropSchedule).toEqual([
      { startsAt: "2027-01-02T13:00:00.000Z" },
      { startsAt: "2027-01-05T13:00:00.000Z" },
    ]);
    const sessions = dropSchedule.map((item, index) => ({
      ...detail.dropSchedule[0]!,
      ...item,
      id: String(index),
      batch: 0,
    }));
    expect(upcomingDropDates(sessions, Date.parse("2027-01-03T00:00:00Z"))).toEqual(["2027-01-05"]);
  });

  it("báo thể lệ bắt buộc ở bản nháp và không mời tải lên sau khi phát hành", () => {
    const text = (status: string, rulesFileUploaded: boolean) =>
      rulesFileText({ status, rulesFileUploaded });
    expect(text("DRAFT", false)).toContain("Bắt buộc có trước khi phát hành");
    expect(text("DRAFT", true)).toContain("thay được");
    expect(text("PUBLISHED", true)).toBe("Đã có tệp thể lệ.");
    expect(text("PUBLISHED", false)).toContain("chưa có thể lệ");
  });
});

it("gom phiên ghép đội cùng ngày theo giờ Việt Nam, giữ thứ tự lịch", () => {
  const days = sessionsByDay([
    { startsAt: "2027-01-05T12:30:00.000Z" },
    { startsAt: "2027-01-05T13:00:00.000Z" },
    { startsAt: "2027-01-05T18:00:00.000Z" },
  ]);
  expect(days.map(({ times }) => times)).toEqual([["19:30", "20:00"], ["01:00"]]);
  expect(days[0]?.date).toContain("2027");
});
