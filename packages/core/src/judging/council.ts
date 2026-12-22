import { ApiError } from "../api/errors";
import { COMPETITION_RESULT_MEDALS } from "./result-state-machine";

export interface CouncilChoice {
  teamId: string;
  rank: number;
  outcome: string;
  /** Bỏ trống khi giải không xếp hạng hoặc đội không đạt giải. */
  medal?: string | null;
}

function isSelected(outcome: string) {
  return outcome === "ADVANCED" || outcome === "AWARDED";
}

const inRankOrder = (a: CouncilChoice, b: CouncilChoice) =>
  a.rank - b.rank || a.teamId.localeCompare(b.teamId, "en");

/** Eliminated teams that outrank a selected team, and the selected teams they outrank. */
function eliminationExceptions(rows: readonly CouncilChoice[]): readonly CouncilChoice[] {
  let bestEliminated = Infinity;
  let worstSelected = -Infinity;
  for (const { rank, outcome } of rows) {
    if (outcome === "ELIMINATED") bestEliminated = Math.min(bestEliminated, rank);
    else if (isSelected(outcome)) worstSelected = Math.max(worstSelected, rank);
  }
  if (bestEliminated >= worstSelected) return [];

  // Each eliminated team must outrank a selection, or vice versa.
  return rows.filter(({ outcome, rank }) =>
    outcome === "ELIMINATED" ? rank < worstSelected : isSelected(outcome) && rank > bestEliminated,
  );
}

/**
 * Teams whose medal order contradicts their ranks, e.g. rank 2 gets GOLD while rank 1 gets SILVER.
 * Awards without a medal are not ordered, so they are never compared.
 */
function medalExceptions(rows: readonly CouncilChoice[]): readonly CouncilChoice[] {
  const level = ({ medal }: CouncilChoice) =>
    COMPETITION_RESULT_MEDALS.findIndex((known) => known === medal);
  const awarded = rows.filter((row) => row.outcome === "AWARDED" && level(row) >= 0);
  return awarded.filter((row) =>
    awarded.some((other) => (row.rank - other.rank) * (level(row) - level(other)) < 0),
  );
}

/** Use ranks after resolveRankedTies. Display scores and request order are irrelevant. */
export function selectionExceptions(rows: readonly CouncilChoice[]): string[] {
  const affected = [...eliminationExceptions(rows), ...medalExceptions(rows)].sort(inRankOrder);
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
      hint: "Cần giải trình khi chọn đội xếp sau thay đội xếp trước hoặc trao giải Nhất, Nhì, Ba khác thứ hạng.",
    });
  return exceptions;
}
