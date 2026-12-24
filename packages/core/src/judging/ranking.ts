import { isCriterionScore } from "./scoring";
import { ApiError } from "../api/errors";

export interface RankingInput {
  teamId: string;
  /** One row per eligible locked scorecard, with columns in tie break priority order. */
  scorecards: readonly (readonly number[])[];
}

export interface RankedTeam {
  teamId: string;
  averageScore: number;
  rank: number;
  tieNeedsDecision: boolean;
}

export interface TieDecision {
  teamIds: readonly string[];
  orderedTeamIds: readonly string[];
  reason: string;
}

interface TeamTotals {
  teamId: string;
  judgeCount: bigint;
  total: bigint;
  criteria: bigint[];
}

function compareMean(a: bigint, aCount: bigint, b: bigint, bCount: bigint): number {
  const difference = b * aCount - a * bCount;
  return difference === 0n ? 0 : difference > 0n ? 1 : -1;
}

function compareTeams(a: TeamTotals, b: TeamTotals): number {
  const overall = compareMean(a.total, a.judgeCount, b.total, b.judgeCount);
  if (overall !== 0) return overall;
  for (const [index, criterion] of a.criteria.entries()) {
    const comparison = compareMean(criterion, a.judgeCount, b.criteria[index]!, b.judgeCount);
    if (comparison !== 0) return comparison;
  }
  return 0;
}

/** Rank by exact means. Teams still tied share a provisional rank. */
export function rankTeams(criterionCount: number, teams: readonly RankingInput[]): RankedTeam[][] {
  if (criterionCount < 3 || criterionCount > 5 || teams.length === 0)
    throw new ApiError("SCORING_INCOMPLETE");

  const totals = teams.map(({ teamId, scorecards }): TeamTotals => {
    if (scorecards.length < 2) {
      throw new ApiError("SCORING_INCOMPLETE", {
        hint: "Mỗi đội cần ít nhất hai bảng điểm đầy đủ đã khóa của giám khảo hợp lệ.",
      });
    }
    const criteria = Array<bigint>(criterionCount).fill(0n);
    for (const card of scorecards) {
      if (card.length !== criterionCount || card.some((v) => !isCriterionScore(v)))
        throw new ApiError("SCORING_INCOMPLETE");
      for (const [index, value] of card.entries())
        criteria[index] = criteria[index]! + BigInt(value * 10);
    }
    return {
      teamId,
      judgeCount: BigInt(scorecards.length),
      total: criteria.reduce((sum, value) => sum + value, 0n),
      criteria,
    };
  });

  const groups: TeamTotals[][] = [];
  for (const team of totals.sort(compareTeams)) {
    const group = groups.at(-1);
    if (group && compareTeams(group[0]!, team) === 0) group.push(team);
    else groups.push([team]);
  }

  let rank = 1;
  return groups.map((group) => {
    const ranked = group.map(({ teamId, total, judgeCount }) => {
      const count = judgeCount * BigInt(criterionCount);
      const cents = (total * 20n + count) / (2n * count);
      return {
        teamId,
        averageScore: Number(cents) / 100,
        rank,
        tieNeedsDecision: group.length > 1,
      };
    });
    rank += group.length;
    return ranked;
  });
}

function teamSetKey(ids: readonly string[]): string {
  return [...ids].sort().join(",");
}

/** Apply only explicit council decisions for entire groups that remain tied. */
export function resolveRankedTies(
  groups: readonly RankedTeam[][],
  decisions: readonly TieDecision[],
) {
  const tiedGroups = groups.filter((group) => group.length > 1);
  const byGroup = new Map(decisions.map((decision) => [teamSetKey(decision.teamIds), decision]));
  const invalid = () =>
    new ApiError("VALIDATION_ERROR", {
      hint: "Các đội vẫn bằng điểm sau khi so hết tiêu chí. Ban tổ chức cần xếp thứ tự đầy đủ và ghi lý do cho từng nhóm còn bằng điểm.",
    });

  if (decisions.length !== tiedGroups.length || byGroup.size !== decisions.length) throw invalid();

  return groups.flatMap<RankedTeam & { tieBreakNote: string | null }>((group) => {
    const first = group[0]!;
    if (group.length === 1) return [{ ...first, tieBreakNote: null }];

    const key = teamSetKey(group.map(({ teamId }) => teamId));
    const decision = byGroup.get(key);
    if (!decision?.reason.trim() || teamSetKey(decision.orderedTeamIds) !== key) throw invalid();

    const teams = new Map(group.map((team) => [team.teamId, team]));
    return decision.orderedTeamIds.map((teamId, offset) => ({
      ...teams.get(teamId)!,
      rank: first.rank + offset,
      tieNeedsDecision: false,
      tieBreakNote: decision.reason.trim(),
    }));
  });
}
