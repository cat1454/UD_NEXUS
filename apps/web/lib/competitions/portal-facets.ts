// Lựa chọn của cột lọc Cổng cuộc thi: số đếm là số cuộc thi còn lại nếu bấm vào lựa chọn đó.
import type { CompetitionPhase } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import { unitLogoUrl } from "@/lib/organizer-units/files";

import { NO_GROUP_KEY } from "./endpoints";
import { countCompetitionGroups } from "./portal-groups";
import { buildCompetitionWhere, type CompetitionFilters } from "./portal-query";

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

/**
 * Mỗi nhóm đếm theo điều kiện của các nhóm khác, bỏ điều kiện của chính nó, nên đổi sang lựa chọn nào
 * cũng ra đúng số đã ghi. Đơn vị và lĩnh vực đang chọn luôn có mặt, kể cả khi còn 0 cuộc thi.
 */
export async function loadCompetitionFacets(
  prisma: PrismaClient,
  filters: CompetitionFilters & { readonly phase: CompetitionPhase },
  now: Date,
): Promise<CompetitionFacets> {
  const { organizerUnitId } = filters;
  const selectedField = filters.field?.trim() ?? "";
  const whereWith = (patch: CompetitionFilters) =>
    buildCompetitionWhere({ ...filters, ...patch }, now);
  const countWith = (flag: "closingSoon" | "singleSchool" | "hasDropSession") =>
    prisma.competition.count({ where: whereWith({ [flag]: "true" }) });
  const [unitGroups, fieldGroups, closingSoon, singleSchool, hasDropSession] = await Promise.all([
    countCompetitionGroups(prisma, "UNIT", whereWith({ organizerUnitId: undefined })),
    countCompetitionGroups(prisma, "FIELD", whereWith({ field: undefined })),
    countWith("closingSoon"),
    countWith("singleSchool"),
    countWith("hasDropSession"),
  ]);
  const unitCounts = new Map(unitGroups.map(({ key, count }) => [key, count]));
  const units = await prisma.organizerUnit.findMany({
    where: {
      OR: [
        { id: { in: [...unitCounts.keys()] } },
        // Chỉ tra tên đơn vị đã có cuộc thi công khai, không lộ đơn vị khác qua id trên URL.
        ...(organizerUnitId === undefined
          ? []
          : [{ id: organizerUnitId, competitions: { some: buildCompetitionWhere({}, now) } }]),
      ],
    },
    select: { id: true, name: true, logoFileKey: true, university: { select: { code: true } } },
  });
  const fields = fieldGroups
    .filter((field) => field.key !== NO_GROUP_KEY)
    .map(({ key, count }) => ({ value: key, count }));
  const isFieldMissing =
    selectedField !== "" &&
    !fields.some(({ value }) => value.toLowerCase() === selectedField.toLowerCase());
  return {
    units: units
      .map((unit) => ({
        id: unit.id,
        name: unit.name,
        universityCode: unit.university?.code ?? "",
        logoUrl: unitLogoUrl(unit),
        count: unitCounts.get(unit.id) ?? 0,
      }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "vi")),
    fields: [...fields, ...(isFieldMissing ? [{ value: selectedField, count: 0 }] : [])].sort(
      (a, b) => b.count - a.count,
    ),
    closingSoon,
    singleSchool,
    hasDropSession,
  };
}
