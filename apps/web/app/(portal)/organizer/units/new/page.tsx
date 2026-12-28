import type { Metadata } from "next";
import { pendingUnitAutoApproveAt } from "@ud-nexus/core";
import { notFound } from "next/navigation";
import { UnitRegistrationView } from "@/components/organizer/unit-registration-view";
import { getPrisma } from "@/lib/db";
import { UNIT_FILES_SELECT, unitLogoUrl, withUnitFiles } from "@/lib/organizer-units/files";
import type { OrganizerUnitItem, UniversityOption } from "@/lib/organizer/portal-client";
import type {
  OrganizerMemberRole,
  OrganizerUnitStatus,
  OrganizerUnitType,
} from "@/lib/organizer/portal-schemas";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = {
  title: "Đơn vị tổ chức",
};

export default async function OrganizerUnitNewPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended) notFound();

  const prisma = getPrisma();
  const membership = { userId: context.userId, revokedAt: null };
  const [universities, rawUnits] = await Promise.all([
    prisma.university.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
    prisma.organizerUnit.findMany({
      where: { members: { some: membership } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
      select: {
        id: true,
        universityId: true,
        name: true,
        unitType: true,
        contactName: true,
        contactEmail: true,
        evidenceUrl: true,
        ...UNIT_FILES_SELECT,
        status: true,
        reviewNote: true,
        reviewedAt: true,
        createdAt: true,
        submittedAt: true,
        suspendedAt: true,
        suspendedReason: true,
        parent: { select: { id: true, name: true, suspendedAt: true } },
        members: { where: membership, select: { role: true } },
        _count: { select: { members: { where: { revokedAt: null } } } },
      },
    }),
  ]);

  const initialUniversities: UniversityOption[] = universities;
  const memberCounts: Record<string, number> = Object.fromEntries(
    rawUnits.map((unit) => [unit.id, unit._count.members]),
  );
  const initialUnits: OrganizerUnitItem[] = rawUnits.map(({ members, ...unit }) => ({
    id: unit.id,
    evidenceFile: withUnitFiles(unit).evidenceFile,
    logoUrl: unitLogoUrl(unit),
    universityId: unit.universityId,
    name: unit.name,
    unitType: unit.unitType as OrganizerUnitType,
    contactName: unit.contactName,
    contactEmail: unit.contactEmail,
    evidenceUrl: unit.evidenceUrl,
    status: unit.status as OrganizerUnitStatus,
    reviewNote: unit.reviewNote,
    reviewedAt: unit.reviewedAt?.toISOString() ?? null,
    createdAt: unit.createdAt.toISOString(),
    submittedAt: unit.submittedAt.toISOString(),
    autoApproveAt: pendingUnitAutoApproveAt(unit)?.toISOString() ?? null,
    suspendedAt: unit.suspendedAt?.toISOString() ?? null,
    suspendedReason: unit.suspendedReason,
    parentUnit: unit.parent === null ? null : { id: unit.parent.id, name: unit.parent.name },
    role: (members[0]?.role ?? "LEAD") as OrganizerMemberRole,
  }));

  return (
    <UnitRegistrationView
      initialUniversities={initialUniversities}
      initialUnits={initialUnits}
      memberCounts={memberCounts}
    />
  );
}
