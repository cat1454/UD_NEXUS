// Dữ liệu trang Tổng quan của khu Giảng viên (SC-50, ADR-57).
import type { PrismaClient } from "@ud-nexus/db";

import { listReceivedInvitations } from "@/lib/invitations/received";
import { loadAdvisorSlots, type AdvisorSlots } from "@/lib/research/advisor-slots";

const MAX_WAITING_PROJECTS = 5;

export interface LecturerOverview {
  readonly waitingProjects: readonly {
    readonly id: string;
    readonly title: string;
    readonly leadName: string;
    readonly updatedAt: string;
  }[];
  readonly waitingCount: number;
  readonly slots: AdvisorSlots;
  readonly invitationCount: number;
}

export async function loadLecturerOverview(
  prisma: PrismaClient,
  userId: string,
  options: { readonly advisorMaxProjects: number; readonly now: Date },
): Promise<LecturerOverview> {
  const waiting = { advisorId: userId, status: "AWAITING_ADVISOR" };
  const [rows, waitingCount, slots, invitations] = await Promise.all([
    prisma.researchProject.findMany({
      where: waiting,
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      take: MAX_WAITING_PROJECTS,
      select: { id: true, title: true, updatedAt: true, lead: { select: { fullName: true } } },
    }),
    prisma.researchProject.count({ where: waiting }),
    loadAdvisorSlots(prisma, userId, options.advisorMaxProjects),
    listReceivedInvitations(prisma, userId, options.now),
  ]);
  return {
    waitingProjects: rows.map((row) => ({
      id: row.id,
      title: row.title,
      leadName: row.lead.fullName,
      updatedAt: row.updatedAt.toISOString(),
    })),
    waitingCount,
    slots,
    invitationCount: invitations.length,
  };
}
