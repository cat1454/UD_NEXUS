import { describe, expect, it } from "vitest";

import { EMPTY_RECRUITMENT_FILTERS, recruitmentListPath } from "./recruitment-client";
import {
  fromVietnamInputValue,
  newRecruitmentDraft,
  toVietnamInputValue,
} from "./recruitment-model";

describe("giờ Việt Nam trong ô nhập", () => {
  it("đổi qua lại không lệch múi giờ", () => {
    expect(toVietnamInputValue("2027-01-05T10:30:00.000Z")).toBe("2027-01-05T17:30");
    expect(fromVietnamInputValue("2027-01-05T17:30")).toBe("2027-01-05T10:30:00.000Z");
    expect(fromVietnamInputValue("")).toBeNull();
  });
});

describe("newRecruitmentDraft", () => {
  const now = Date.parse("2027-01-01T00:00:00.000Z");

  it("mặc định tuyển 7 ngày", () => {
    const draft = newRecruitmentDraft(null, "2027-02-01T00:00:00.000Z", now);
    expect(draft).toMatchObject({ neededAxis: "TECH_DATA", applyDeadline: "2027-01-08T07:00" });
  });

  it("không đề xuất hạn sau hạn đăng ký dù hạn đăng ký lẻ giây", () => {
    const draft = newRecruitmentDraft("BUSINESS_MODEL", "2027-01-03T16:59:59.000Z", now);
    expect(draft).toMatchObject({
      neededAxis: "BUSINESS_MODEL",
      applyDeadline: "2027-01-03T23:59",
    });
  });
});

describe("recruitmentListPath", () => {
  it("chỉ gửi bộ lọc đã chọn", () => {
    expect(recruitmentListPath({ ...EMPTY_RECRUITMENT_FILTERS, minSlots: "2" }, 1, 12)).toBe(
      "/api/v1/team-recruitments?page=1&size=12&minSlots=2",
    );
  });
});
