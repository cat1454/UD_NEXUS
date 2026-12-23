// Số cuộc thi của từng nhóm trên toàn bộ kết quả lọc (API-16, G01, T-421). Mỗi cách nhóm dùng tối đa
// hai truy vấn, không phụ thuộc số cuộc thi hay trang hiện tại.
import { vietnamYearOf } from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

import { NO_GROUP_KEY, type CompetitionGroup, type CompetitionGroupBy } from "./endpoints";

export function countCompetitionGroups(
  prisma: PrismaClient,
  groupBy: CompetitionGroupBy,
  where: Prisma.CompetitionWhereInput,
): Promise<CompetitionGroup[]> {
  switch (groupBy) {
    case "UNIT":
      return countByUnit(prisma, where);
    case "FIELD":
      return countByField(prisma, where);
    case "YEAR":
      return countByYear(prisma, where);
  }
}

const byLabel = (a: CompetitionGroup, b: CompetitionGroup) => a.label.localeCompare(b.label, "vi");

async function countByUnit(prisma: PrismaClient, where: Prisma.CompetitionWhereInput) {
  const rows = await prisma.competition.groupBy({
    by: ["organizerUnitId"],
    where,
    _count: { _all: true },
  });
  const units = await prisma.organizerUnit.findMany({
    where: { id: { in: rows.map((row) => row.organizerUnitId) } },
    select: { id: true, name: true },
  });
  const names = new Map(units.map((unit) => [unit.id, unit.name]));
  return rows
    .map((row) => ({
      key: row.organizerUnitId,
      label: names.get(row.organizerUnitId) ?? "",
      count: row._count._all,
    }))
    .sort(byLabel);
}

/** Bộ lọc lĩnh vực không phân biệt hoa thường nên "AI" và "ai" là một nhóm. */
async function countByField(prisma: PrismaClient, where: Prisma.CompetitionWhereInput) {
  const rows = await prisma.competition.groupBy({
    by: ["field"],
    where,
    orderBy: { field: "asc" },
    _count: { _all: true },
  });
  const groups = new Map<string, CompetitionGroup>();
  let withoutField = 0;
  for (const { field, _count } of rows) {
    if (field === null) {
      withoutField += _count._all;
      continue;
    }
    const id = field.toLowerCase();
    const current = groups.get(id);
    groups.set(id, {
      key: current?.key ?? field,
      label: current?.label ?? field,
      count: (current?.count ?? 0) + _count._all,
    });
  }
  return withRemainder([...groups.values()].sort(byLabel), "Chưa phân lĩnh vực", withoutField);
}

async function countByYear(prisma: PrismaClient, where: Prisma.CompetitionWhereInput) {
  const [rounds, total] = await prisma.$transaction([
    prisma.round.findMany({ where: { seq: 1, competition: where }, select: { opensAt: true } }),
    prisma.competition.count({ where }),
  ]);
  const counts = new Map<number, number>();
  for (const { opensAt } of rounds) {
    const year = vietnamYearOf(opensAt);
    counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  const groups = [...counts]
    .sort(([a], [b]) => b - a)
    .map(([year, count]) => ({ key: String(year), label: `Năm ${year}`, count }));
  return withRemainder(groups, "Chưa có lịch vòng 1", total - rounds.length);
}

function withRemainder(groups: CompetitionGroup[], label: string, count: number) {
  return count > 0 ? [...groups, { key: NO_GROUP_KEY, label, count }] : groups;
}
