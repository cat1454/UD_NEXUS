// Bộ xử lý API-08, API-15, API-133, API-134 (U02, QT1, QT12, ADR-15).
import {
  ApiError,
  SCHOOL_EMAIL_OTP_RESEND_SECONDS,
  SCHOOL_EMAIL_OTP_TTL_SECONDS,
  activeConsentFilter,
  normalizeSchoolEmail,
} from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { sendSchoolEmailOtp, type Mailer } from "@ud-nexus/mailer";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import type { SchoolEmailOtpStore } from "@/lib/auth/school-email-otp";
import { grantStaffOnVerification } from "@/lib/auth/staff-role";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

import { audienceOf, findActiveSchoolDomain } from "./school-domain";
import type {
  listUniversitiesEndpoint,
  requestSchoolEmailOtpEndpoint,
  updateStudentIdentityEndpoint,
  verifySchoolEmailOtpEndpoint,
} from "./endpoints";
import { logDiagnostic } from "@/lib/api/telemetry";
import { isUniqueViolation } from "@/lib/prisma-errors";

export interface MeDeps {
  readonly prisma: () => PrismaClient;
  readonly otpStore: () => SchoolEmailOtpStore;
  readonly mailer: () => Mailer;
  readonly generateOtpCode: () => string;
  readonly now: () => Date;
}

export function createListUniversitiesHandler(
  deps: Pick<MeDeps, "prisma">,
): ApiHandler<typeof listUniversitiesEndpoint> {
  return async () => {
    const universities = await deps.prisma().university.findMany({
      where: { isActive: true },
      select: { id: true, code: true, name: true },
      orderBy: { code: "asc" },
    });
    return Response.json(universities);
  };
}

export function createUpdateStudentIdentityHandler(
  deps: Pick<MeDeps, "prisma" | "now">,
): ApiHandler<typeof updateStudentIdentityEndpoint> {
  return async ({ body, request }) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now());

    if (session.user.verificationStatus !== "UNVERIFIED") {
      throw new ApiError("CONFLICT", {
        message: "Tài khoản đã được xác minh nên không thể khai báo lại Trường và MSSV.",
      });
    }

    const studentCodeConsent = await prisma.consentRecord.findFirst({
      where: { userId: session.userId, ...activeConsentFilter("STUDENT_CODE") },
      select: { id: true },
    });
    if (studentCodeConsent === null) {
      throw new ApiError("CONSENT_REQUIRED", {
        message: "Cần đồng ý cho lưu Mã số sinh viên trước khi khai báo.",
        hint: "Xác nhận đồng ý rồi thử lại.",
      });
    }

    const university = await prisma.university.findFirst({
      where: { id: body.universityId, isActive: true },
      select: { id: true },
    });
    if (university === null) {
      throw new ApiError("NOT_FOUND", {
        message: "Không tìm thấy trường thành viên đang hoạt động.",
        hint: "Chọn trường trong danh sách.",
      });
    }

    try {
      const updated = await prisma.$transaction(async (tx) => {
        await lockUserIdentityForUpdate(tx, session.userId);
        const current = await tx.user.findUniqueOrThrow({
          where: { id: session.userId },
          select: { verificationStatus: true },
        });
        if (current.verificationStatus !== "UNVERIFIED") {
          throw new ApiError("CONFLICT", {
            message: "Tài khoản đã được xác minh nên không thể khai báo lại Trường và MSSV.",
          });
        }

        return tx.user.update({
          where: { id: session.userId },
          data: {
            universityId: university.id,
            studentCode: body.studentCode,
            verificationStatus: "UNVERIFIED",
            verifiedById: null,
            verifiedAt: null,
          },
          select: { universityId: true, studentCode: true },
        });
      });

      return Response.json({
        universityId: updated.universityId ?? university.id,
        studentCode: updated.studentCode ?? body.studentCode,
        verificationStatus: "UNVERIFIED" as const,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError("CONFLICT", {
          message: "Mã số sinh viên này đã gắn với một tài khoản khác trong cùng trường.",
          hint: "Kiểm tra lại MSSV hoặc liên hệ Ban tổ chức để đối chiếu.",
          cause: error,
        });
      }
      throw error;
    }
  };
}

export function createRequestSchoolEmailOtpHandler(
  deps: MeDeps,
): ApiHandler<typeof requestSchoolEmailOtpEndpoint> {
  return async ({ body, request, correlationId }) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now());

    if (session.user.verificationStatus !== "UNVERIFIED") {
      throw new ApiError("CONFLICT", {
        message: "Tài khoản đã được xác minh trường trước đó.",
      });
    }

    const schoolEmail = normalizeSchoolEmail(body.schoolEmail);
    const domainMatch = await findActiveSchoolDomain(prisma, schoolEmail);
    if (domainMatch === null) {
      throw new ApiError("SCHOOL_EMAIL_DOMAIN_NOT_ALLOWED");
    }
    // Chặn trước khi gửi mã: xác minh xong thì không đổi email trường được nữa.
    if (body.forStaffRole && (await audienceOf(prisma, domainMatch)) === "STUDENT") {
      throw new ApiError("SCHOOL_EMAIL_DOMAIN_NOT_ALLOWED", {
        message: "Đây là email sinh viên của trường.",
        hint: "Nhập email cán bộ do trường cấp. Nếu bạn là sinh viên, hãy dùng lối đăng nhập Sinh viên.",
      });
    }

    const takenBy = await prisma.user.findFirst({
      where: { schoolEmail, id: { not: session.userId } },
      select: { id: true },
    });
    if (takenBy !== null) {
      throw new ApiError("SCHOOL_EMAIL_TAKEN");
    }

    const otpStore = deps.otpStore();
    const code = deps.generateOtpCode();
    const challenge = await otpStore.issueChallenge({
      userId: session.userId,
      schoolEmail,
      universityId: domainMatch.universityId,
      code,
    });
    if (!challenge.allowed) {
      throw new ApiError("RATE_LIMITED", {
        details: { retryAfterSeconds: challenge.retryAfterSeconds },
      });
    }

    try {
      await sendSchoolEmailOtp(deps.mailer(), {
        to: schoolEmail,
        code,
        universityName: domainMatch.university.name,
      });
    } catch (error) {
      await otpStore
        .rollbackChallenge(session.userId, schoolEmail)
        .catch((rollbackError: unknown) => {
          logDiagnostic("Không hoàn tác được trạng thái OTP trên Redis sau khi gửi SMTP thất bại", {
            correlationId,
            refs: { user: session.userId },
            error: rollbackError,
          });
        });
      throw new ApiError("SERVICE_NOT_READY", {
        message: "Chưa gửi được thư chứa mã OTP tới email trường.",
        hint: "Thử lại sau ít phút hoặc dùng luồng khai báo Trường + MSSV.",
        cause: error,
      });
    }

    return Response.json(
      {
        expiresInSeconds: SCHOOL_EMAIL_OTP_TTL_SECONDS,
        resendAfterSeconds: SCHOOL_EMAIL_OTP_RESEND_SECONDS,
      },
      { status: 202 },
    );
  };
}

export function createVerifySchoolEmailOtpHandler(
  deps: Pick<MeDeps, "prisma" | "otpStore" | "now">,
): ApiHandler<typeof verifySchoolEmailOtpEndpoint> {
  return async ({ body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);

    if (session.user.verificationStatus !== "UNVERIFIED") {
      throw new ApiError("CONFLICT", {
        message: "Tài khoản đã được xác minh trường trước đó.",
      });
    }

    const schoolEmail = normalizeSchoolEmail(body.schoolEmail);
    const result = await deps.otpStore().verifyChallenge({
      userId: session.userId,
      schoolEmail,
      code: body.code,
    });

    if (result.status === "MAX_ATTEMPTS") {
      throw new ApiError("OTP_MAX_ATTEMPTS");
    }
    if (result.status !== "MATCH") {
      throw new ApiError("OTP_INVALID_OR_EXPIRED");
    }

    const domainMatch = await findActiveSchoolDomain(prisma, schoolEmail);
    if (domainMatch === null) {
      throw new ApiError("SCHOOL_EMAIL_DOMAIN_NOT_ALLOWED");
    }

    try {
      const updated = await prisma.$transaction(async (tx) => {
        await lockUserIdentityForUpdate(tx, session.userId);
        const current = await tx.user.findUniqueOrThrow({
          where: { id: session.userId },
          select: { verificationStatus: true, systemRole: true },
        });
        if (current.verificationStatus !== "UNVERIFIED") {
          throw new ApiError("CONFLICT", {
            message: "Tài khoản đã được xác minh trường trước đó.",
          });
        }

        const takenBy = await tx.user.findFirst({
          where: { schoolEmail, id: { not: session.userId } },
          select: { id: true },
        });
        if (takenBy !== null) {
          throw new ApiError("SCHOOL_EMAIL_TAKEN");
        }

        const verified = await tx.user.update({
          where: { id: session.userId },
          data: {
            universityId: domainMatch.universityId,
            schoolEmail,
            verificationStatus: "DOMAIN_VERIFIED",
            verifiedById: null,
            verifiedAt: now,
          },
          select: { universityId: true, schoolEmail: true, verifiedAt: true },
        });
        // Chỉ email cán bộ mới đổi vai trò, và chỉ ở lần xác minh đầu tiên (ADR-57). Không cấp ADMIN.
        const systemRole = await grantStaffOnVerification(tx, {
          userId: session.userId,
          systemRole: current.systemRole,
          accountType: domainMatch.accountType,
          correlationId,
          now,
        });
        return { ...verified, systemRole };
      });

      return Response.json({
        universityId: updated.universityId ?? domainMatch.universityId,
        schoolEmail: updated.schoolEmail ?? schoolEmail,
        verificationStatus: "DOMAIN_VERIFIED" as const,
        verifiedAt: (updated.verifiedAt ?? now).toISOString(),
        systemRole: updated.systemRole,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError("SCHOOL_EMAIL_TAKEN", { cause: error });
      }
      throw error;
    }
  };
}
