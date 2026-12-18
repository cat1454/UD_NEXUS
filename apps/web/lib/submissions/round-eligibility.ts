// B02, QT10. Chỉ kết quả loại đã công bố mới chặn đội ở các vòng sau.
export function priorElimination(competitionId: string, roundSeq: number) {
  return {
    competitionId,
    status: "PUBLISHED",
    outcome: "ELIMINATED",
    round: { seq: { lt: roundSeq } },
  };
}

export function participatingTeams(competitionId: string, roundSeq?: number) {
  return {
    competitionId,
    status: { not: "WITHDRAWN" },
    ...(roundSeq !== undefined && roundSeq > 1
      ? { competitionResults: { none: priorElimination(competitionId, roundSeq) } }
      : {}),
  };
}
