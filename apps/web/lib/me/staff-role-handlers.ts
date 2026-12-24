// API-205 (ADR-57): người dùng xin vai trò Cán bộ, giảng viên khi email trường không đủ để tự cấp.
import { ApiError, type StaffRoleRequestStatus } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { hasOpenStudentWork } from "@/lib/auth/staff-role";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

import { audienceOf, findActiveSchoolDomain } from "./school-domain";
import type { createStaffRoleRequestEndpoint } from "./staff-role-endpoints";

interface StaffRoleDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

export function createStaffRoleRequestHandler(
  deps: StaffRoleDeps,
): ApiHandler<typeof createStaffRoleRequestEndpoint> {
  return async ({ request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const { userId } = await requireSession(prisma, request, now);

    const created = await prisma.$transaction(async (tx) => {
      await lockUserIdentityForUpdate(tx, userId);
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { systemRole: true, schoolEmail: true, verificationStatus: true },
      });
      if (user.systemRole !== "STUDENT") {
        throw new ApiError("CONFLICT", {
          message: "Tài khoản này đã có quyền cán bộ.",
          hint: "Tải lại trang để vào khu làm việc của bạn.",
        });
      }
      const domain =
        user.verificationStatus === "UNVERIFIED" || user.schoolEmail === null
          ? null
          : await findActiveSchoolDomain(tx, user.schoolEmail);
      if (domain === null) {
        throw new ApiError("CONFLICT", {
          message: "Bạn chưa xác minh email trường.",
          hint: "Xác minh email do trường cấp trước, rồi gửi yêu cầu.",
        });
      }
      if ((await audienceOf(tx, domain)) === "STUDENT") {
        throw new ApiError("CONFLICT", {
          message: "Tài khoản này đã xác minh bằng email sinh viên.",
          hint: "Đăng nhập bằng một tài khoản Google khác rồi xác minh email cán bộ.",
        });
      }
      if (await hasOpenStudentWork(tx, userId)) {
        throw new ApiError("CONFLICT", {
          message: "Tài khoản này còn đội thi hoặc đề tài NCKH đang hoạt động.",
          hint: "Rời đội và đóng đề tài trước, hoặc dùng một tài khoản Google khác cho vai trò giảng viên.",
        });
      }
      const pending = await tx.staffRoleRequest.findFirst({
        where: { userId, status: "PENDING" },
        select: { id: true },
      });
      if (pending !== null) {
        throw new ApiError("CONFLICT", {
          message: "Yêu cầu của bạn đang chờ duyệt.",
          hint: "Quản trị viên Đại học Đà Nẵng sẽ xem yêu cầu này. Bạn không cần gửi lại.",
        });
      }
      return tx.staffRoleRequest.create({
        data: { userId, createdAt: now },
        select: { id: true, createdAt: true },
      });
    });

    return Response.json(
      {
        id: created.id,
        status: "PENDING" satisfies StaffRoleRequestStatus,
        createdAt: created.createdAt.toISOString(),
      },
      { status: 201 },
    );
  };
}
