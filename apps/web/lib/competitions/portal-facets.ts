// Lựa chọn của cột lọc Cổng cuộc thi: chỉ gồm giá trị đang có cuộc thi, kèm số cuộc thi trong giai đoạn.
import type { CompetitionPhase } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import { unitLogoUrl } from "@/lib/organizer-units/files";

import { NO_GROUP_KEY } from "./endpoints";
import { countCompetitionGroups } from "./portal-groups";
import { buildCompetitionWhere } from "./portal-query";

export interface CompetitionFacets {
  readonly units: readonly {
    readonly id: string;
    readonly name: string;
    readonly universityCode: string;
    readonly logoUrl: string | null;
    readonly count: number;
  }[];
  readonly fields: readonly { readonly value: string; readonly count: number }[];
  readonly closingSoon: number;
  readonly singleSchool: number;
  readonly hasDropSession: number;
}

export async function loadCompetitionFacets(
  prisma: PrismaClient,
  phase: CompetitionPhase,
  now: Date,
): Promise<CompetitionFacets> {
  const where = buildCompetitionWhere({ phase }, now);
  const countWith = (flag: "closingSoon" | "singleSchool" | "hasDropSession") =>
    prisma.competition.count({ where: buildCompetitionWhere({ phase, [flag]: "true" }, now) });
  const [units, fields, closingSoon, singleSchool, hasDropSession] = await Promise.all([
    countCompetitionGroups(prisma, "UNIT", where),
    countCompetitionGroups(prisma, "FIELD", where),
    countWith("closingSoon"),
    countWith("singleSchool"),
    countWith("hasDropSession"),
  ]);
  const schools = await prisma.organizerUnit.findMany({
    where: { id: { in: units.map((unit) => unit.key) } },
    select: { id: true, logoFileKey: true, university: { select: { code: true } } },
  });
  const unitsById = new Map(schools.map((unit) => [unit.id, unit]));
  return {
    units: units
      .map(({ key, label, count }) => {
        const unit = unitsById.get(key);
        return {
          id: key,
          name: label,
          universityCode: unit?.university?.code ?? "",
          logoUrl: unit === undefined ? null : unitLogoUrl(unit),
          count,
        };
      })
      .sort((a, b) => b.count - a.count),
    fields: fields
      .filter((field) => field.key !== NO_GROUP_KEY)
      .map(({ key, count }) => ({ value: key, count }))
      .sort((a, b) => b.count - a.count),
    closingSoon,
    singleSchool,
    hasDropSession,
  };
}
