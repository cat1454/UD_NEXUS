// Trạng thái liên kết email cán bộ của người đang đăng nhập, cho trang /lecturer/link (SC-51, ADR-57).
import type { PrismaClient } from "@ud-nexus/db";

import { hasOpenStudentWork } from "@/lib/auth/staff-role";
import { audienceOf, findActiveSchoolDomain } from "@/lib/me/school-domain";

export type LecturerLinkState =
  /** Chưa xác minh trường: nhập email cán bộ và mã OTP. */
  | { readonly kind: "verify" }
  /** Đã xác minh email nhưng email không đủ để tự cấp: gửi yêu cầu cho Quản trị viên. */
  | {
      readonly kind: "request";
      readonly schoolEmail: string;
      readonly rejectedReason: string | null;
    }
  | { readonly kind: "pending"; readonly schoolEmail: string; readonly createdAt: string }
  /** Còn đội thi hoặc đề tài của sinh viên. */
  | { readonly kind: "student-work" }
  /** Đã xác minh là sinh viên, bằng email sinh viên hoặc đối chiếu MSSV. */
  | { readonly kind: "student-account" };

export async function loadLecturerLinkState(
  prisma: PrismaClient,
  userId: string,
): Promise<LecturerLinkState> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      schoolEmail: true,
      verificationStatus: true,
      staffRoleRequests: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 1,
        select: { status: true, createdAt: true, decisionReason: true },
      },
    },
  });
  const { schoolEmail } = user;
  const latest = user.staffRoleRequests[0];
  if (latest?.status === "PENDING" && schoolEmail !== null) {
    return { kind: "pending", schoolEmail, createdAt: latest.createdAt.toISOString() };
  }

  const isVerified = user.verificationStatus !== "UNVERIFIED";
  if (isVerified) {
    const domain = schoolEmail === null ? null : await findActiveSchoolDomain(prisma, schoolEmail);
    if (schoolEmail === null || domain === null) return { kind: "student-account" };
    if ((await audienceOf(prisma, domain)) === "STUDENT") return { kind: "student-account" };
  }
  if (await hasOpenStudentWork(prisma, userId)) return { kind: "student-work" };
  if (!isVerified || schoolEmail === null) return { kind: "verify" };
  return {
    kind: "request",
    schoolEmail,
    rejectedReason: latest?.status === "REJECTED" ? latest.decisionReason : null,
  };
}
