import { describe, expect, it } from "vitest";

import {
  computeServerOffsetMs,
  formatMmSs,
  formatTimerSpoken,
  milestoneAnnouncementFor,
  secondsRemaining,
} from "./clock";

describe("drop room clock", () => {
  it("đếm theo giờ máy chủ và không trôi khi tab ngủ (bước nhảy Date.now lớn)", () => {
    const serverTime = "2026-12-22T13:02:00.000Z";
    const phaseEndsAtMs = Date.parse("2026-12-22T13:10:00.000Z");
    const clientSkewedNowMs = Date.parse("2026-12-22T13:02:30.000Z"); // máy khách chạy nhanh 30s

    const offset = computeServerOffsetMs(serverTime, clientSkewedNowMs);
    expect(offset).toBe(-30_000);
    expect(secondsRemaining(phaseEndsAtMs, offset, clientSkewedNowMs)).toBe(480);

    // Giả lập tab ngủ 3 phút
    const afterSleep = clientSkewedNowMs + 180_000;
    expect(secondsRemaining(phaseEndsAtMs, offset, afterSleep)).toBe(300);

    // Sát hạn 1ms vẫn là 1 giây, quá hạn là 0
    const almostDone = phaseEndsAtMs - offset - 1;
    expect(secondsRemaining(phaseEndsAtMs, offset, almostDone)).toBe(1);
    expect(secondsRemaining(phaseEndsAtMs, offset, phaseEndsAtMs - offset + 5000)).toBe(0);
  });

  it("định dạng mm:ss, câu đọc tiếng Việt và mốc aria-live", () => {
    expect(formatMmSs(480)).toBe("8:00");
    expect(formatMmSs(65)).toBe("1:05");
    expect(formatMmSs(0)).toBe("0:00");

    expect(formatTimerSpoken(125)).toBe("Còn 2 phút 5 giây.");
    expect(formatTimerSpoken(120)).toBe("Còn 2 phút.");
    expect(formatTimerSpoken(10)).toBe("Còn 10 giây.");
    expect(formatTimerSpoken(0)).toBe("Đã hết giờ thảo luận.");

    expect(milestoneAnnouncementFor(60)).toContain("1 phút");
    expect(milestoneAnnouncementFor(10)).toContain("10 giây");
    expect(milestoneAnnouncementFor(0)).toContain("hết");
    expect(milestoneAnnouncementFor(45)).toBeNull();
  });
});
