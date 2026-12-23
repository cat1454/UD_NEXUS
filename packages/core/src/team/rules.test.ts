import { describe, expect, it } from "vitest";

import {
  checkCompetitionAllowsTeamCreation,
  hasValidStudentIdentity,
  isStudentVerificationRejected,
  isTeamMembershipChangeOpen,
  pickCurrentRound,
} from "./rules";

describe("isStudentVerificationRejected", () => {
  it.each([
    ["UNVERIFIED", 1, true],
    ["UNVERIFIED", null, false],
    ["DOMAIN_VERIFIED", 1, false],
    ["MANUALLY_VERIFIED", 1, false],
  ])("%s, lần từ chối %s: %s", (verificationStatus, adminRejectedVersion, expected) => {
    expect(isStudentVerificationRejected({ verificationStatus, adminRejectedVersion })).toBe(
      expected,
    );
  });
});

describe("hasValidStudentIdentity (QT1)", () => {
  it("chấp nhận DOMAIN_VERIFIED và MANUALLY_VERIFIED khi có universityId", () => {
    expect(
      hasValidStudentIdentity({
        universityId: "u-dut",
        verificationStatus: "DOMAIN_VERIFIED",
        studentCode: null,
      }),
    ).toBe(true);

    expect(
      hasValidStudentIdentity({
        universityId: "u-due",
        verificationStatus: "MANUALLY_VERIFIED",
        studentCode: null,
      }),
    ).toBe(true);
  });

  it("chấp nhận UNVERIFIED dự phòng khi có đủ universityId và studentCode khác rỗng", () => {
    expect(
      hasValidStudentIdentity({
        universityId: "u-vku",
        verificationStatus: "UNVERIFIED",
        studentCode: "23IT001",
      }),
    ).toBe(true);
  });

  it("từ chối khi thiếu universityId, thiếu studentCode ở trạng thái UNVERIFIED hoặc REJECTED", () => {
    expect(
      hasValidStudentIdentity({
        universityId: null,
        verificationStatus: "UNVERIFIED",
        studentCode: null,
      }),
    ).toBe(false);

    expect(
      hasValidStudentIdentity({
        universityId: "u-vku",
        verificationStatus: "UNVERIFIED",
        studentCode: "   ",
      }),
    ).toBe(false);

    expect(
      hasValidStudentIdentity({
        universityId: "u-vku",
        verificationStatus: "REJECTED",
        studentCode: "23IT001",
      }),
    ).toBe(false);
  });
});

describe("isTeamMembershipChangeOpen (U06, QT7)", () => {
  const deadline = new Date("2027-01-10T12:00:00.000Z");
  const round = { seq: 1, status: "OPEN", submissionDeadline: deadline };

  it("cho đổi thành viên đến đúng hạn, kể cả trước khi mở vòng đầu", () => {
    expect(isTeamMembershipChangeOpen("PUBLISHED", [round], deadline)).toBe(true);
    expect(
      isTeamMembershipChangeOpen("PUBLISHED", [{ ...round, status: "UPCOMING" }], deadline),
    ).toBe(true);
    expect(
      isTeamMembershipChangeOpen(
        "PUBLISHED",
        [
          { ...round, seq: 1, status: "DONE" },
          { ...round, seq: 2 },
        ],
        deadline,
      ),
    ).toBe(true);
  });

  it("chặn khi quá hạn, cuộc thi đóng hoặc vòng tiếp theo chưa mở", () => {
    expect(isTeamMembershipChangeOpen("PUBLISHED", [round], new Date(deadline.getTime() + 1))).toBe(
      false,
    );
    expect(isTeamMembershipChangeOpen("JUDGING", [round], deadline)).toBe(false);
    expect(isTeamMembershipChangeOpen("PUBLISHED", [], deadline)).toBe(false);
    expect(
      isTeamMembershipChangeOpen(
        "PUBLISHED",
        [
          { ...round, status: "CLOSED" },
          { ...round, seq: 2, status: "UPCOMING" },
        ],
        deadline,
      ),
    ).toBe(false);
  });
});

describe("checkCompetitionAllowsTeamCreation (API-21)", () => {
  const now = new Date("2026-12-10T10:00:00.000Z");
  const openRound = {
    seq: 1,
    status: "OPEN",
    opensAt: new Date("2026-12-09T00:00:00.000Z"),
    submissionDeadline: new Date("2026-12-20T00:00:00.000Z"),
  };

  it("cho phép khi cuộc thi PUBLISHED, còn hạn đăng ký (kể cả đúng hạn) và có vòng OPEN hoặc vòng 1 UPCOMING", () => {
    expect(
      checkCompetitionAllowsTeamCreation(
        { status: "PUBLISHED", registrationDeadline: new Date("2026-12-15T00:00:00.000Z") },
        [openRound],
        now,
      ),
    ).toEqual({ allowed: true });

    // Lập đội sớm khi vòng 1 đang UPCOMING và còn hạn đăng ký.
    expect(
      checkCompetitionAllowsTeamCreation(
        { status: "PUBLISHED", registrationDeadline: new Date("2026-12-15T00:00:00.000Z") },
        [{ ...openRound, seq: 1, status: "UPCOMING" }],
        now,
      ),
    ).toEqual({ allowed: true });

    // Đúng thời điểm hạn đăng ký (now === registrationDeadline) vẫn hợp lệ cho cả UPCOMING và OPEN.
    expect(
      checkCompetitionAllowsTeamCreation(
        { status: "PUBLISHED", registrationDeadline: new Date(now.getTime()) },
        [{ ...openRound, seq: 1, status: "UPCOMING" }],
        now,
      ),
    ).toEqual({ allowed: true });

    expect(
      checkCompetitionAllowsTeamCreation(
        { status: "PUBLISHED", registrationDeadline: new Date(now.getTime()) },
        [openRound],
        now,
      ),
    ).toEqual({ allowed: true });
  });

  it("từ chối khi cuộc thi chưa PUBLISHED hoặc đã chuyển trạng thái sau", () => {
    expect(
      checkCompetitionAllowsTeamCreation(
        { status: "JUDGING", registrationDeadline: new Date("2026-12-15T00:00:00.000Z") },
        [openRound],
        now,
      ),
    ).toEqual({ allowed: false, reason: "COMPETITION_NOT_PUBLISHED" });
  });

  it("từ chối khi đã quá hạn đăng ký (kể cả khi vòng 1 UPCOMING hoặc OPEN)", () => {
    expect(
      checkCompetitionAllowsTeamCreation(
        { status: "PUBLISHED", registrationDeadline: new Date("2026-12-10T09:59:59.999Z") },
        [openRound],
        now,
      ),
    ).toEqual({ allowed: false, reason: "REGISTRATION_DEADLINE_PASSED" });

    expect(
      checkCompetitionAllowsTeamCreation(
        { status: "PUBLISHED", registrationDeadline: new Date("2026-12-10T09:59:59.999Z") },
        [{ ...openRound, seq: 1, status: "UPCOMING" }],
        now,
      ),
    ).toEqual({ allowed: false, reason: "REGISTRATION_DEADLINE_PASSED" });
  });

  it("từ chối khi không có vòng OPEN (vòng 1 đã đóng dù vòng 2 UPCOMING) hoặc vòng đã quá submissionDeadline", () => {
    expect(
      checkCompetitionAllowsTeamCreation(
        { status: "PUBLISHED", registrationDeadline: new Date("2026-12-15T00:00:00.000Z") },
        [
          { ...openRound, seq: 1, status: "CLOSED" },
          { ...openRound, seq: 2, status: "UPCOMING" },
        ],
        now,
      ),
    ).toEqual({ allowed: false, reason: "NO_OPEN_ROUND" });

    expect(
      checkCompetitionAllowsTeamCreation(
        { status: "PUBLISHED", registrationDeadline: new Date("2026-12-15T00:00:00.000Z") },
        [{ ...openRound, submissionDeadline: new Date("2026-12-10T09:00:00.000Z") }],
        now,
      ),
    ).toEqual({ allowed: false, reason: "NO_OPEN_ROUND" });
  });
});

describe("pickCurrentRound (API-22)", () => {
  it("ưu tiên vòng OPEN, sau đó JUDGING, UPCOMING, và cuối cùng là vòng mới nhất", () => {
    expect(pickCurrentRound([])).toBeNull();
    expect(
      pickCurrentRound([
        { seq: 2, status: "UPCOMING" },
        { seq: 1, status: "OPEN" },
      ]),
    ).toEqual({ seq: 1, status: "OPEN" });
    expect(
      pickCurrentRound([
        { seq: 1, status: "DONE" },
        { seq: 2, status: "JUDGING" },
      ]),
    ).toEqual({ seq: 2, status: "JUDGING" });
    expect(
      pickCurrentRound([
        { seq: 1, status: "DONE" },
        { seq: 2, status: "CLOSED" },
      ]),
    ).toEqual({ seq: 2, status: "CLOSED" });
  });
});
