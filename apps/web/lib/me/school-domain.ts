// Tra tên miền email trường đang kích hoạt (QT1, A02).
import { emailDomainOf, schoolEmailAudience, type SchoolEmailAudience } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

type DomainReader = Pick<PrismaClient, "emailDomain">;

export async function findActiveSchoolDomain(prisma: DomainReader, schoolEmail: string) {
  const domain = emailDomainOf(schoolEmail);
  if (domain === null) return null;
  return prisma.emailDomain.findFirst({
    where: {
      domain,
      isActive: true,
      university: { isActive: true },
    },
    select: {
      universityId: true,
      accountType: true,
      university: { select: { name: true } },
    },
  });
}

/** Email này dành cho cán bộ, cho sinh viên, hay trường dùng chung một tên miền (ADR-57). */
export async function audienceOf(
  prisma: DomainReader,
  domain: { readonly universityId: string; readonly accountType: string },
): Promise<SchoolEmailAudience> {
  const staffDomain = await prisma.emailDomain.findFirst({
    where: { universityId: domain.universityId, accountType: "STAFF", isActive: true },
    select: { id: true },
  });
  return schoolEmailAudience({
    accountType: domain.accountType,
    universityHasStaffDomain: staffDomain !== null,
  });
}
