import { ApiError } from "../api/errors";

export interface CouncilChoice {
  teamId: string;
  rank: number;
  outcome: string;
}

function isSelected(outcome: string) {
  return outcome === "ADVANCED" || outcome === "AWARDED";
}

/** Use ranks after resolveRankedTies. Display scores and request order are irrelevant. */
export function selectionExceptions(rows: readonly CouncilChoice[]): string[] {
  let bestEliminated = Infinity;
  let worstSelected = -Infinity;
  for (const { rank, outcome } of rows) {
    if (outcome === "ELIMINATED") bestEliminated = Math.min(bestEliminated, rank);
    else if (isSelected(outcome)) worstSelected = Math.max(worstSelected, rank);
  }
  if (bestEliminated >= worstSelected) return [];

  // Each eliminated team must outrank a selection, or vice versa.
  const affected = rows
    .filter(({ outcome, rank }) =>
      outcome === "ELIMINATED"
        ? rank < worstSelected
        : isSelected(outcome) && rank > bestEliminated,
    )
    .sort((a, b) => a.rank - b.rank || a.teamId.localeCompare(b.teamId, "en"));
  return [...new Set(affected.map(({ teamId }) => teamId))];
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
