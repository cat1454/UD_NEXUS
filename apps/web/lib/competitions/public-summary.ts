import type { PrismaClient } from "@ud-nexus/db";

import { PUBLIC_COMPETITION_STATUSES } from "./endpoints";

export interface PublicCompetitionSummary {
  readonly slug: string;
  readonly title: string;
  readonly organizerName: string;
  readonly registrationDeadline: Date;
}

/** Thông tin cho thẻ mô tả. Bản nháp trả `null` với mọi người, kể cả Ban tổ chức, để không lộ tên khi chia sẻ. */
export async function loadPublicCompetitionSummary(
  prisma: PrismaClient,
  slug: string,
): Promise<PublicCompetitionSummary | null> {
  const row = await prisma.competition.findFirst({
    where: { slug, status: { in: [...PUBLIC_COMPETITION_STATUSES] } },
    select: {
      slug: true,
      title: true,
      registrationDeadline: true,
      organizerUnit: { select: { name: true } },
    },
  });
  return row === null
    ? null
    : {
        slug: row.slug,
        title: row.title,
        organizerName: row.organizerUnit.name,
        registrationDeadline: row.registrationDeadline,
      };
}

export interface PublicCompetitionPath {
  readonly slug: string;
  readonly updatedAt: Date;
}

/** Một sitemap chứa tối đa 50.000 địa chỉ; chừa chỗ cho các trang cố định. */
const SITEMAP_COMPETITION_LIMIT = 49_000;

export async function listPublicCompetitionPaths(
  prisma: PrismaClient,
): Promise<readonly PublicCompetitionPath[]> {
  return prisma.competition.findMany({
    where: { status: { in: [...PUBLIC_COMPETITION_STATUSES] } },
    orderBy: { updatedAt: "desc" },
    take: SITEMAP_COMPETITION_LIMIT,
    select: { slug: true, updatedAt: true },
  });
}

const deadlineFormat = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

export function describePublicCompetition(competition: PublicCompetitionSummary): string {
  return `${competition.title}, do ${competition.organizerName} tổ chức. Hạn đăng ký ${deadlineFormat.format(competition.registrationDeadline)}. Xem thể lệ, lịch các vòng và đăng ký đội trên UD_NEXUS.`;
}
