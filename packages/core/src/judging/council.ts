import { ApiError } from "../api/errors";

export interface CouncilChoice {
  teamId: string;
  rank: number;
  outcome: string;
}

/** All teams on either side of an inversion, in ranking order. */
export function selectionExceptions(rows: readonly CouncilChoice[]): string[] {
  const ordered = [...rows].sort((a, b) => a.rank - b.rank);
  const firstOut = ordered.find((r) => r.outcome === "ELIMINATED");
  const lastIn = ordered.filter((r) => r.outcome === "AWARDED" || r.outcome === "ADVANCED").at(-1);
  if (!firstOut || !lastIn || firstOut.rank >= lastIn.rank) return [];
  return ordered
    .filter((r) => r.rank >= firstOut.rank && r.rank <= lastIn.rank && r.outcome !== "")
    .map((r) => r.teamId);
}

export function validateCouncilSelection(
  rows: readonly CouncilChoice[],
  final: boolean,
  reason?: string | null,
) {
  const selected = final ? "AWARDED" : "ADVANCED";
  if (rows.some((r) => r.outcome !== "ELIMINATED" && r.outcome !== selected))
    throw new ApiError("VALIDATION_ERROR", {
      hint: final
        ? "Vòng cuối chỉ xét giải hoặc dừng lại."
        : "Vòng này chỉ xét đi tiếp hoặc dừng lại.",
    });
  if (!final && !rows.some((r) => r.outcome === selected))
    throw new ApiError("VALIDATION_ERROR", { hint: "Cần ít nhất một đội đi tiếp." });
  const exceptions = selectionExceptions(rows);
  if (exceptions.length && !reason?.trim())
    throw new ApiError("VALIDATION_ERROR", {
      hint: "Cần giải trình khi chọn đội xếp sau thay đội xếp trước.",
    });
  return exceptions;
}
