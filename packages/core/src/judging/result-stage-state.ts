/** The final round advances the competition; intermediate rounds leave it published. */
export function canStageRoundResults(
  roundStatus: string,
  competitionStatus: string,
  isFinalRound: boolean,
) {
  if (roundStatus !== "JUDGING") return false;
  return isFinalRound
    ? competitionStatus === "JUDGING" || competitionStatus === "RESULTS_STAGED"
    : competitionStatus === "PUBLISHED" || competitionStatus === "JUDGING";
}
