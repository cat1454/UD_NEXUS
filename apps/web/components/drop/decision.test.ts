import { describe, expect, it } from "vitest";

import {
  DROP_CHOICE_RULE,
  OUTCOME_TITLES,
  choiceLabel,
  choiceOptionDescription,
  computeOffsetMs,
  formatDateTimeGmt7,
  formatRemainingDuration,
  remainingSecondsFromServer,
  revealLabel,
} from "./decision";

describe("decision helpers", () => {
  it("phân biệt nhãn và mô tả lựa chọn theo hai kiểu phòng và vai trò", () => {
    expect(revealLabel("TEAM")).toBe("Mời vào đội");
    expect(revealLabel("CANDIDATE")).toBe("Vào đội");
    expect(revealLabel("SOLO")).toBe("Xem danh tính và lập đội");

    expect(choiceLabel("SAVE_CONNECTION", "SOLO")).toBe("Lưu kết nối 7 ngày");
    expect(choiceLabel("END", "TEAM")).toBe("Kết thúc");
    expect(choiceOptionDescription("REVEAL", "TEAM")).toContain("ứng viên");
    expect(choiceOptionDescription("REVEAL", "CANDIDATE")).toContain("Trưởng nhóm");
    expect(choiceOptionDescription("REVEAL", "SOLO")).toContain("lập đội mới");
  });

  it("có đủ tiêu đề cho 4 kết quả phòng", () => {
    expect(OUTCOME_TITLES.TEAM_FORMED).toBeTruthy();
    expect(OUTCOME_TITLES.CANDIDATE_JOINED).toBeTruthy();
    expect(OUTCOME_TITLES.CONNECTION_SAVED).toBeTruthy();
    expect(OUTCOME_TITLES.ENDED).toBeTruthy();
  });

  it("đếm ngược theo giờ máy chủ khi tab ngủ và định dạng hạn 7 ngày", () => {
    const serverTime = "2026-12-22T13:10:00.000Z";
    const deadline = "2026-12-22T13:11:30.000Z";
    const clientNow = Date.parse("2026-12-22T13:10:20.000Z");
    const offset = computeOffsetMs(serverTime, clientNow);

    expect(remainingSecondsFromServer(deadline, offset, clientNow)).toBe(90);
    expect(remainingSecondsFromServer(deadline, offset, clientNow + 45_000)).toBe(45);
    expect(remainingSecondsFromServer(deadline, offset, clientNow + 100_000)).toBe(0);

    const sevenDaysLater = "2026-12-29T13:10:00.000Z";
    expect(formatRemainingDuration(sevenDaysLater, Date.parse(serverTime))).toBe(
      "Còn 7 ngày 0 giờ",
    );
    expect(formatRemainingDuration(serverTime, Date.parse(sevenDaysLater))).toBe("Đã hết hạn");
    expect(formatDateTimeGmt7("2026-12-22T13:00:00.000Z")).toContain("20:00");
  });

  it("giải thích quy tắc lựa chọn bằng lời thường, khớp phép lấy lựa chọn thấp hơn ở core", () => {
    expect(DROP_CHOICE_RULE).toBe(
      "Không ai thấy bạn chọn gì. Hai bạn chọn khác nhau thì lấy mức nhẹ hơn, theo thứ tự: Kết thúc, Lưu kết nối, Lập đội.",
    );
    expect(choiceOptionDescription("SAVE_CONNECTION", "SOLO")).toContain("7 ngày");
    expect(choiceOptionDescription("END", "SOLO")).toContain("Thẻ tổng kết");
  });
});
