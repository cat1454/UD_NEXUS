// B02, QT10. Từ vòng 2, chỉ đội có kết quả ADVANCED đã công bố ở vòng liền trước
// mới được dự vòng (cùng quy tắc với hasEligiblePreviousRoundResult và T-060).
export function participatingTeams(competitionId: string, roundSeq?: number) {
  return {
    competitionId,
    status: { not: "WITHDRAWN" },
    ...(roundSeq !== undefined && roundSeq > 1
      ? {
          competitionResults: {
            some: {
              competitionId,
              status: "PUBLISHED",
              outcome: "ADVANCED",
              round: { seq: roundSeq - 1 },
            },
          },
        }
      : {}),
  };
}
