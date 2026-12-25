// Tra cứu hồ sơ và tải báo cáo tổng kết theo quyền (R08, QT13, QT15, QT16, T-159):
// API-144 GET /api/v1/research-projects
// API-145 GET /api/v1/research-projects/{id}
// API-155 GET /api/v1/research-projects/{id}/report
import { extname } from "node:path";

import {
  ApiError,
  RESEARCH_VIEWER_ROLES,
  pageMeta,
  toSkipTake,
  type ResearchViewerRole,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";
import { ObjectStorageError } from "@ud-nexus/object-storage";

import { authorizedApiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";

import { advisorCapacity, loadAdvisorSlots } from "./advisor-slots";
import type { ResearchDeps, ResearchReportDeps } from "./deps";
import {
  downloadResearchReportEndpoint,
  getResearchProjectEndpoint,
  listResearchProjectsEndpoint,
} from "./read-endpoints";
import { readableBy, roleWhere } from "./read-scope";

const REPORT_MIME_TYPES: Readonly<Record<string, string>> = {
  ".pdf": "application/pdf",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

const personSelect = { id: true, fullName: true } satisfies Prisma.UserSelect;
const studentSelect = {
  ...personSelect,
  university: { select: { name: true } },
} satisfies Prisma.UserSelect;

type PersonRow = Prisma.UserGetPayload<{ select: typeof personSelect }>;
type StudentRow = Prisma.UserGetPayload<{ select: typeof studentSelect }>;

const toPerson = (user: PersonRow) => ({ userId: user.id, displayName: user.fullName });
const toStudent = (user: StudentRow) => ({
  ...toPerson(user),
  universityName: user.university?.name ?? null,
});

/** Cùng điều kiện với API-22: chỉ thành viên đang hoạt động đọc được đội, nên mới thấy liên kết (QT16). */
const linkVisibleTo = (userId: string): Prisma.ResearchCompetitionLinkWhereInput => ({
  team: { members: { some: { userId, leftAt: null } } },
});

/** Hỏi lại CSDL theo từng vai trò để nhãn vai trò luôn khớp đúng điều kiện cấp quyền đọc. */
async function rolesByProject(
  prisma: PrismaClient,
  userId: string,
  projectIds: readonly string[],
): Promise<ReadonlyMap<string, ResearchViewerRole[]>> {
  const matches = await Promise.all(
    RESEARCH_VIEWER_ROLES.map((role) =>
      prisma.researchProject.findMany({
        where: { id: { in: [...projectIds] }, ...roleWhere(role, userId) },
        select: { id: true },
      }),
    ),
  );
  return new Map(
    projectIds.map((id) => [
      id,
      RESEARCH_VIEWER_ROLES.filter((_, index) => matches[index]?.some((row) => row.id === id)),
    ]),
  );
}

export function listResearchProjectsRoute(deps: ResearchDeps) {
  return authorizedApiRoute(listResearchProjectsEndpoint, async (request) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now(), { requireActive: true });

    return async ({ query }) => {
      const where: Prisma.ResearchProjectWhereInput = {
        AND: [
          query.role === undefined ? readableBy(userId) : roleWhere(query.role, userId),
          query.status === undefined ? {} : { status: query.status },
          query.teamId === undefined
            ? {}
            : {
                competitionLinks: { some: { teamId: query.teamId, ...linkVisibleTo(userId) } },
              },
        ],
      };
      const { skip, take } = toSkipTake(query);
      const [rows, total] = await Promise.all([
        prisma.researchProject.findMany({
          where,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          skip,
          take,
          select: {
            id: true,
            title: true,
            status: true,
            updatedAt: true,
            lead: { select: { fullName: true } },
            advisor: { select: { fullName: true } },
            unit: { select: { name: true } },
            report: { select: { acceptance: { select: { outcome: true } } } },
          },
        }),
        prisma.researchProject.count({ where }),
      ]);
      const roles = await rolesByProject(
        prisma,
        userId,
        rows.map((row) => row.id),
      );
      return Response.json({
        data: rows.map((row) => ({
          id: row.id,
          title: row.title,
          status: row.status,
          outcome: row.report?.acceptance?.outcome ?? null,
          myRoles: roles.get(row.id) ?? [],
          leadName: row.lead.fullName,
          advisorName: row.advisor?.fullName ?? null,
          unitName: row.unit?.name ?? null,
          updatedAt: row.updatedAt.toISOString(),
        })),
        meta: pageMeta(query, total),
      });
    };
  });
}

export function getResearchProjectRoute(deps: ResearchDeps) {
  return authorizedApiRoute(getResearchProjectEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id } = await readParams();

    return async () => {
      const project = await prisma.researchProject.findFirst({
        where: { id, ...readableBy(userId) },
        select: detailSelect(userId),
      });
      if (!project) throw new ApiError("NOT_FOUND");
      const roles = (await rolesByProject(prisma, userId, [project.id])).get(project.id) ?? [];
      // Chỉ chủ nhiệm bản nháp cần biết trước giảng viên có thể không xác nhận được.
      const capacity =
        project.status === "DRAFT" && project.advisor !== null && roles.includes("LEAD")
          ? advisorCapacity(
              await loadAdvisorSlots(prisma, project.advisor.id, deps.advisorMaxProjects),
            )
          : null;
      return Response.json({ ...toDetail(project, roles), advisorCapacity: capacity });
    };
  });
}

function detailSelect(userId: string) {
  return {
    id: true,
    title: true,
    summary: true,
    question: true,
    objective: true,
    method: true,
    status: true,
    createdAt: true,
    updatedAt: true,
    lead: { select: studentSelect },
    advisor: { select: personSelect },
    unit: { select: { id: true, name: true } },
    members: {
      where: { OR: [{ status: "ACCEPTED" }, { project: { leadId: userId } }] },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { status: true, updatedAt: true, user: { select: studentSelect } },
    },
    decisions: {
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        stage: true,
        approved: true,
        reason: true,
        createdAt: true,
        actor: { select: personSelect },
      },
    },
    report: {
      select: {
        note: true,
        submittedAt: true,
        submitter: { select: personSelect },
        acceptance: {
          select: {
            outcome: true,
            comment: true,
            decidedAt: true,
            actor: { select: personSelect },
          },
        },
      },
    },
    competitionLinks: {
      where: linkVisibleTo(userId),
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        direction: true,
        team: { select: { id: true, name: true } },
        competition: { select: { title: true } },
      },
    },
  } satisfies Prisma.ResearchProjectSelect;
}

type DetailRow = Prisma.ResearchProjectGetPayload<{ select: ReturnType<typeof detailSelect> }>;

function toDetail(project: DetailRow, myRoles: readonly ResearchViewerRole[]) {
  const acceptance = project.report?.acceptance;
  return {
    id: project.id,
    title: project.title,
    summary: project.summary,
    question: project.question,
    objective: project.objective,
    method: project.method,
    status: project.status,
    myRoles,
    lead: toStudent(project.lead),
    advisor: project.advisor && toPerson(project.advisor),
    unit: project.unit && { unitId: project.unit.id, name: project.unit.name },
    members: project.members.map((member) => ({
      ...toStudent(member.user),
      status: member.status,
      updatedAt: member.updatedAt.toISOString(),
    })),
    decisions: project.decisions.map(({ actor, createdAt, ...decision }) => ({
      ...decision,
      actorName: actor.fullName,
      createdAt: createdAt.toISOString(),
    })),
    report: project.report && {
      note: project.report.note,
      submitterName: project.report.submitter.fullName,
      submittedAt: project.report.submittedAt.toISOString(),
    },
    acceptance: acceptance
      ? {
          outcome: acceptance.outcome,
          comment: acceptance.comment,
          actorName: acceptance.actor.fullName,
          decidedAt: acceptance.decidedAt.toISOString(),
        }
      : null,
    competitionLinks: project.competitionLinks.map((link) => ({
      teamId: link.team.id,
      teamName: link.team.name,
      competitionTitle: link.competition.title,
      direction: link.direction,
    })),
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

export function downloadReportRoute(deps: ResearchReportDeps) {
  return authorizedApiRoute(downloadResearchReportEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id } = await readParams();

    return async () => {
      const report = await prisma.researchReport.findFirst({
        where: { projectId: id, project: readableBy(userId) },
        select: { objectKey: true },
      });
      if (!report) throw new ApiError("NOT_FOUND");
      const extension = extname(report.objectKey);
      const contentType = REPORT_MIME_TYPES[extension];
      if (!contentType) throw new Error("Tệp báo cáo có phần mở rộng ngoài danh sách cho phép.");
      const stream = await deps
        .storage()
        .get(report.objectKey)
        .catch((error: unknown) => {
          if (error instanceof ObjectStorageError && error.status === 404) {
            throw new ApiError("NOT_FOUND");
          }
          throw error;
        });
      return new Response(stream, {
        headers: {
          "Content-Type": contentType,
          "Content-Disposition": `attachment; filename="bao-cao-tong-ket${extension}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store",
        },
      });
    };
  });
}
