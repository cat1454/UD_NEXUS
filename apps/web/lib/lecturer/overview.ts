// Dữ liệu trang Tổng quan của khu Giảng viên (SC-50, ADR-57).
import { RESEARCH_ADVISING_STATUSES } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import { listReceivedInvitations } from "@/lib/invitations/received";

const MAX_WAITING_PROJECTS = 5;

export interface LecturerOverview {
  readonly waitingProjects: readonly {
    readonly id: string;
    readonly title: string;
    readonly leadName: string;
    readonly updatedAt: string;
  }[];
  readonly waitingCount: number;
  readonly advisingCount: number;
  readonly advisorMaxProjects: number;
  readonly invitationCount: number;
}

export async function loadLecturerOverview(
  prisma: PrismaClient,
  userId: string,
  options: { readonly advisorMaxProjects: number; readonly now: Date },
): Promise<LecturerOverview> {
  const waiting = { advisorId: userId, status: "AWAITING_ADVISOR" };
  const [rows, waitingCount, advisingCount, invitations] = await Promise.all([
    prisma.researchProject.findMany({
      where: waiting,
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      take: MAX_WAITING_PROJECTS,
      select: { id: true, title: true, updatedAt: true, lead: { select: { fullName: true } } },
    }),
    prisma.researchProject.count({ where: waiting }),
    prisma.researchProject.count({
      where: { advisorId: userId, status: { in: [...RESEARCH_ADVISING_STATUSES] } },
    }),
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
    advisingCount,
    advisorMaxProjects: options.advisorMaxProjects,
    invitationCount: invitations.length,
  };
}
