import { describe, expect, it } from "vitest";

import {
  checkCompetitionAllowsTeamCreation,
  hasValidStudentIdentity,
  pickCurrentRound,
} from "./rules";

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

describe("checkCompetitionAllowsTeamCreation (API-21)", () => {
  const now = new Date("2026-12-10T10:00:00.000Z");
  const openRound = {
    seq: 1,
    status: "OPEN",
    opensAt: new Date("2026-12-09T00:00:00.000Z"),
    submissionDeadline: new Date("2026-12-20T00:00:00.000Z"),
  };

  it("cho phép khi cuộc thi PUBLISHED, chưa quá registrationDeadline và có vòng OPEN còn hạn", () => {
    expect(
      checkCompetitionAllowsTeamCreation(
        { status: "PUBLISHED", registrationDeadline: new Date("2026-12-15T00:00:00.000Z") },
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

  it("từ chối khi đã quá hạn đăng ký", () => {
    expect(
      checkCompetitionAllowsTeamCreation(
        { status: "PUBLISHED", registrationDeadline: new Date("2026-12-10T09:59:59.000Z") },
        [openRound],
        now,
      ),
    ).toEqual({ allowed: false, reason: "REGISTRATION_DEADLINE_PASSED" });
  });

  it("từ chối khi không có vòng OPEN hoặc vòng OPEN đã quá submissionDeadline", () => {
    expect(
      checkCompetitionAllowsTeamCreation(
        { status: "PUBLISHED", registrationDeadline: new Date("2026-12-15T00:00:00.000Z") },
        [{ ...openRound, status: "UPCOMING" }],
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
