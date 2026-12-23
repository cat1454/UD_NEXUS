import { describe, expect, it } from "vitest";

import { applyIdentityOutcome, isVerificationRejectedError } from "./identity-state";

const base = {
  verificationStatus: "UNVERIFIED",
  hasValidIdentity: false,
  verificationRejected: false,
  schoolEmail: null as string | null,
  hasStudentCodeConsent: false,
};

describe("applyIdentityOutcome", () => {
  it("khai trường và MSSV lần đầu thì dùng được ngay", () => {
    expect(applyIdentityOutcome(base, { verificationStatus: "UNVERIFIED" })).toMatchObject({
      hasValidIdentity: true,
      verificationRejected: false,
      hasStudentCodeConsent: true,
    });
  });

  it("người đã bị từ chối khai lại MSSV vẫn phải chờ xác minh", () => {
    const rejected = { ...base, verificationRejected: true };
    expect(applyIdentityOutcome(rejected, { verificationStatus: "UNVERIFIED" })).toMatchObject({
      hasValidIdentity: false,
      verificationRejected: true,
    });
  });

  it("xác minh bằng email trường gỡ chặn ngay", () => {
    const rejected = { ...base, verificationRejected: true };
    expect(
      applyIdentityOutcome(rejected, {
        verificationStatus: "DOMAIN_VERIFIED",
        schoolEmail: "sv@vku.udn.vn",
      }),
    ).toMatchObject({
      hasValidIdentity: true,
      verificationRejected: false,
      schoolEmail: "sv@vku.udn.vn",
    });
  });
});

describe("isVerificationRejectedError", () => {
  it("chỉ nhận lỗi định danh có lý do bị từ chối", () => {
    const errorCode = "STUDENT_IDENTITY_REQUIRED";
    expect(
      isVerificationRejectedError({ errorCode, details: { reason: "VERIFICATION_REJECTED" } }),
    ).toBe(true);
    expect(isVerificationRejectedError({ errorCode, details: undefined })).toBe(false);
  });
});
