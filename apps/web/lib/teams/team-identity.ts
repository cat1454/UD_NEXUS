// Định danh sinh viên khi lập hoặc vào đội (QT1). Dùng chung cho mọi lối tạo tư cách thành viên đội.
import {
  ApiError,
  hasValidStudentIdentity,
  isStudentVerificationRejected,
  type StudentIdentitySnapshot,
} from "@ud-nexus/core";

import { VERIFICATION_REJECTED_REASON } from "./identity-state";

export interface TeamIdentity extends StudentIdentitySnapshot {
  readonly adminRejectedVersion: number | null;
}

/** Trả trường của sinh viên đủ điều kiện vào đội; ném `STUDENT_IDENTITY_REQUIRED` nếu chưa đủ. */
export function requireTeamIdentity(user: TeamIdentity): string {
  if (isStudentVerificationRejected(user)) {
    throw new ApiError("STUDENT_IDENTITY_REQUIRED", {
      message: "Trường và MSSV của bạn bị từ chối xác minh.",
      hint: "Xác minh bằng email trường, hoặc sửa trường và MSSV rồi chờ Ban tổ chức hoặc Quản trị viên xác minh lại.",
      details: { reason: VERIFICATION_REJECTED_REASON },
    });
  }
  if (!hasValidStudentIdentity(user) || user.universityId === null) {
    throw new ApiError("STUDENT_IDENTITY_REQUIRED");
  }
  return user.universityId;
}

/** Như trên nhưng không ném lỗi, dùng cho người còn lại trong cặp lập đội. */
export function hasTeamIdentity(user: TeamIdentity): boolean {
  return hasValidStudentIdentity(user) && !isStudentVerificationRejected(user);
}
