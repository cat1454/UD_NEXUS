// Kiểm thử đơn vị cho view-models và one-time invite link storage của T-052.
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearOneTimeInviteLink,
  readOneTimeInviteLink,
  rememberOneTimeInviteLink,
} from "./invite-link-storage";
import {
  computeInviteRemainingMs,
  describeEligibilityMissingItems,
  describeTeamStatusLabel,
  describeVerificationBadge,
  formatRetryAfterDuration,
  formatTeamMemberRole,
  formatTeamSource,
  inspectInviteCodeInput,
  isCompetitionRegistrationClosed,
  isInviteExpiredAt,
  isUuidString,
  resolveCompetitionSelection,
  scheduleInviteExpirationTimer,
  validateInviteCodeBeforeSubmit,
  validateTeamName,
} from "./view-models";

describe("inspectInviteCodeInput & validateInviteCodeBeforeSubmit (U06)", () => {
  it("chấp nhận chữ thường, dấu cách, gạch ngang và chuẩn hóa O→0, I/L→1 thành XXX-XXX", () => {
    expect(inspectInviteCodeInput("k7x p3m")).toEqual({
      formatted: "K7X-P3M",
      normalizedRaw: "K7XP3M",
      formatWarning: null,
    });
    expect(inspectInviteCodeInput("  oil-abc  ")).toEqual({
      formatted: "011-ABC",
      normalizedRaw: "011ABC",
      formatWarning: null,
    });
    expect(validateInviteCodeBeforeSubmit("k7x p3m")).toBeNull();
    expect(validateInviteCodeBeforeSubmit("K7X-P3M")).toBeNull();
  });

  it("không báo cảnh báo sớm khi người dùng chưa nhập đủ 6 ký tự", () => {
    expect(inspectInviteCodeInput("")).toEqual({
      formatted: null,
      normalizedRaw: null,
      formatWarning: null,
    });
    expect(inspectInviteCodeInput("k7x")).toEqual({
      formatted: null,
      normalizedRaw: null,
      formatWarning: null,
    });
  });

  it("cảnh báo rõ khi chứa chữ U hoặc sai độ dài", () => {
    expect(inspectInviteCodeInput("K7U-P3M").formatWarning).toContain("không dùng chữ U");
    expect(inspectInviteCodeInput("K7X-P3M9").formatWarning).toContain("đúng 6 ký tự");
    expect(validateInviteCodeBeforeSubmit("")).toContain("Nhập mã mời");
    expect(validateInviteCodeBeforeSubmit("abc")).toContain("đúng 6 ký tự");
    expect(validateInviteCodeBeforeSubmit("K7U-P3M")).toContain("không đúng định dạng");
  });
});

describe("validateTeamName (U05)", () => {
  it("chấp nhận tên hợp lệ và từ chối tên rỗng hoặc vượt 120 ký tự", () => {
    expect(validateTeamName("Đội Bách Kinh VKU")).toBeNull();
    expect(validateTeamName("   ")).toContain("Nhập tên đội");
    expect(validateTeamName("A".repeat(121))).toContain("120");
  });
});

describe("describeEligibilityMissingItems (QT3)", () => {
  it("trả mảng rỗng khi đội đã đủ điều kiện", () => {
    expect(
      describeEligibilityMissingItems(
        { eligible: true, memberCount: 3, universityCount: 2, reasons: [] },
        { minTeamSize: 3, maxTeamSize: 5, minUniversities: 2 },
        [
          { code: "DUT", name: "ĐH Bách khoa" },
          { code: "VKU", name: "ĐH CNTT & TT Việt - Hàn" },
        ],
      ),
    ).toEqual([]);
  });

  it("nêu rõ từng điều kiện còn thiếu (sĩ số và số trường khác nhau)", () => {
    const missing = describeEligibilityMissingItems(
      {
        eligible: false,
        memberCount: 2,
        universityCount: 1,
        reasons: ["TEAM_TOO_SMALL", "INSUFFICIENT_UNIVERSITIES"],
      },
      { minTeamSize: 3, maxTeamSize: 5, minUniversities: 2 },
      [
        { code: "DUE", name: "ĐH Kinh tế" },
        { code: "DUE", name: "ĐH Kinh tế" },
      ],
    );
    expect(missing).toHaveLength(2);
    expect(missing[0]).toContain("tối thiểu 1 thành viên");
    expect(missing[1]).toContain("tối thiểu 1 trường thành viên Đại học Đà Nẵng khác");
    expect(missing[1]).toContain("DUE");
  });

  it("xử lý trường hợp vượt quá quy mô tối đa", () => {
    const missing = describeEligibilityMissingItems(
      {
        eligible: false,
        memberCount: 6,
        universityCount: 2,
        reasons: ["TEAM_TOO_LARGE"],
      },
      { minTeamSize: 3, maxTeamSize: 5, minUniversities: 2 },
      [{ code: "DUT", name: "ĐH Bách khoa" }],
    );
    expect(missing).toEqual(["Đội đang vượt 1 thành viên so với giới hạn tối đa 5 người."]);
  });
});

describe("format helpers", () => {
  it("định dạng thời gian chờ 429 theo giây, phút và giờ", () => {
    expect(formatRetryAfterDuration(45)).toBe("45 giây");
    expect(formatRetryAfterDuration(120)).toBe("2 phút");
    expect(formatRetryAfterDuration(3600)).toBe("1 giờ");
    expect(formatRetryAfterDuration(5400)).toBe("1 giờ 30 phút");
  });

  it("ánh xạ nhãn vai trò, nguồn đội, trạng thái đội và trạng thái xác minh bằng tiếng Việt", () => {
    expect(formatTeamMemberRole("LEADER")).toBe("Trưởng nhóm");
    expect(formatTeamMemberRole("MEMBER")).toBe("Thành viên");
    expect(formatTeamSource("DIRECT")).toBeNull();
    expect(formatTeamSource("DROP_SESSION")).toContain("Phiên ghép đội");
    expect(describeTeamStatusLabel("RECRUITING")).toBe("Đang tìm thêm thành viên");
    expect(describeTeamStatusLabel("ELIGIBLE")).toBe("Đủ điều kiện dự thi");
    expect(describeTeamStatusLabel("WITHDRAWN")).toBe("Đã rút khỏi cuộc thi");
    expect(describeVerificationBadge("DOMAIN_VERIFIED")).toEqual({
      statusKey: "APPROVED",
      label: "Đã xác thực trường",
    });
    expect(describeVerificationBadge("MANUALLY_VERIFIED")).toEqual({
      statusKey: "APPROVED",
      label: "Đã xác minh thủ công",
    });
    expect(describeVerificationBadge("UNVERIFIED")).toEqual({
      statusKey: "PENDING",
      label: "Chờ đối chiếu",
    });
  });

  it("kiểm định dạng UUID chuẩn", () => {
    expect(isUuidString("0194b4d2-8a4f-7b20-9a10-123456789abc")).toBe(true);
    expect(isUuidString("not-a-uuid")).toBe(false);
  });
});

describe("resolveCompetitionSelection & isCompetitionRegistrationClosed (P2 review #287)", () => {
  it("loại đúng cuộc thi đã quá hạn đăng ký theo giờ máy chủ", () => {
    const nowMs = Date.parse("2026-12-16T12:00:00.000Z");
    expect(isCompetitionRegistrationClosed("2026-12-16T11:59:59.000Z", nowMs)).toBe(true);
    expect(isCompetitionRegistrationClosed("2026-12-16T12:00:00.000Z", nowMs)).toBe(false);
    expect(isCompetitionRegistrationClosed("2026-12-20T12:00:00.000Z", nowMs)).toBe(false);
  });

  it("giữ đúng competitionId từ đường dẫn kể cả khi nằm ở cuối danh sách (tải từ trang 2)", () => {
    const resolved = resolveCompetitionSelection({
      items: [{ id: "comp-1" }, { id: "comp-page-2" }],
      initialCompetitionId: "comp-page-2",
      currentSelectedId: "comp-page-2",
      existingTeamCompetitionIds: [],
    });
    expect(resolved).toEqual({
      selectedCompetitionId: "comp-page-2",
      requestedUnavailable: false,
    });
  });

  it("không tự chuyển sang cuộc thi khác khi competitionId từ đường dẫn đã hết hạn hoặc không khả dụng", () => {
    const resolved = resolveCompetitionSelection({
      items: [{ id: "comp-other-1" }, { id: "comp-other-2" }],
      initialCompetitionId: "comp-expired-or-missing",
      currentSelectedId: "comp-expired-or-missing",
      existingTeamCompetitionIds: [],
    });
    expect(resolved).toEqual({
      selectedCompetitionId: "",
      requestedUnavailable: true,
    });
  });

  it("khi không có competitionId trên đường dẫn thì chọn cuộc thi đầu tiên chưa tham gia", () => {
    const resolved = resolveCompetitionSelection({
      items: [{ id: "comp-joined" }, { id: "comp-open" }],
      initialCompetitionId: "",
      currentSelectedId: "",
      existingTeamCompetitionIds: ["comp-joined"],
    });
    expect(resolved).toEqual({
      selectedCompetitionId: "comp-open",
      requestedUnavailable: false,
    });
  });
});

describe("scheduleInviteExpirationTimer & live invite expiry (P2 review #287)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("tự chuyển trạng thái từ còn hạn sang hết hạn theo giờ máy chủ mà không cần reload và xóa đường dẫn lưu tạm", () => {
    vi.useFakeTimers();
    // Giả lập đồng hồ máy khách chậm hơn giờ máy chủ 30 giây.
    const clientStartMs = Date.parse("2026-12-16T12:00:00.000Z");
    const serverStartMs = Date.parse("2026-12-16T12:00:30.000Z");
    const serverOffsetMs = serverStartMs - clientStartMs;
    const expiresAt = "2026-12-16T12:00:40.000Z"; // Còn đúng 10 giây theo giờ máy chủ.

    vi.setSystemTime(clientStartMs);

    const store = new Map<string, string>();
    const fakeStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (k) => store.get(k) ?? null,
      key: (i) => [...store.keys()][i] ?? null,
      removeItem: (k) => {
        store.delete(k);
      },
      setItem: (k, v) => {
        store.set(k, v);
      },
    };
    vi.stubGlobal("window", { sessionStorage: fakeStorage });

    rememberOneTimeInviteLink({
      teamId: "team-1",
      userId: "user-1",
      inviteCode: "K7X-P3M",
      inviteLink: "http://localhost:3000/teams/join?token=live-token",
      expiresAt,
    });

    expect(isInviteExpiredAt({ isExpired: false, expiresAt }, serverStartMs)).toBe(false);
    expect(computeInviteRemainingMs(expiresAt, serverOffsetMs, Date.now())).toBe(10_000);

    let expiredFlag = false;
    const cancel = scheduleInviteExpirationTimer({
      expiresAt,
      serverOffsetMs,
      onExpire: () => {
        clearOneTimeInviteLink("team-1");
        expiredFlag = true;
      },
    });

    // Sau 9 giây: vẫn còn hạn và đường dẫn lưu tạm vẫn còn.
    vi.advanceTimersByTime(9_000);
    expect(expiredFlag).toBe(false);
    expect(
      readOneTimeInviteLink({
        teamId: "team-1",
        userId: "user-1",
        expectedInviteCode: "K7X-P3M",
        expectedExpiresAt: expiresAt,
      }),
    ).toBe("http://localhost:3000/teams/join?token=live-token");

    // Sau thêm 1 giây (đúng 10 giây theo giờ máy chủ, dù máy khách vẫn ở 12:00:10): hết hạn ngay, xóa link lưu tạm.
    vi.advanceTimersByTime(1_000);
    expect(expiredFlag).toBe(true);
    expect(isInviteExpiredAt({ isExpired: false, expiresAt }, Date.now() + serverOffsetMs)).toBe(
      true,
    );
    expect(
      readOneTimeInviteLink({
        teamId: "team-1",
        userId: "user-1",
        expectedInviteCode: "K7X-P3M",
        expectedExpiresAt: expiresAt,
      }),
    ).toBeNull();

    cancel();
  });

  it("hủy timer đúng cách khi unmount trước thời điểm hết hạn", () => {
    vi.useFakeTimers();
    const nowMs = Date.parse("2026-12-16T12:00:00.000Z");
    vi.setSystemTime(nowMs);
    const onExpire = vi.fn();
    const cancel = scheduleInviteExpirationTimer({
      expiresAt: "2026-12-16T12:00:05.000Z",
      serverOffsetMs: 0,
      onExpire,
    });

    vi.advanceTimersByTime(2_000);
    cancel();
    vi.advanceTimersByTime(10_000);
    expect(onExpire).not.toHaveBeenCalled();
  });
});
