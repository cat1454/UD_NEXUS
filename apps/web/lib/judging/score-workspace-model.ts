import type { JudgeAssignmentDetail } from "./score-workspace-api";

export type ScoreDraft = Record<string, number | undefined>;
export type ScoreComments = Record<string, string>;

export function initialScoreDraft(assignment: JudgeAssignmentDetail): ScoreDraft {
  return Object.fromEntries(
    assignment.score?.items.map((item) => [item.criterionId, item.value]) ?? [],
  );
}

export function initialScoreComments(assignment: JudgeAssignmentDetail): ScoreComments {
  return Object.fromEntries(
    assignment.score?.items.map((item) => [item.criterionId, item.comment ?? ""]) ?? [],
  );
}

export function isScoreComplete(assignment: JudgeAssignmentDetail, draft: ScoreDraft): boolean {
  return (
    assignment.rubric.length >= 3 &&
    assignment.rubric.length <= 5 &&
    assignment.rubric.every((criterion) => {
      const value = draft[criterion.criterionId];
      return Number.isInteger(value) && value! >= 1 && value! <= 10;
    })
  );
}

export function serializeScoreDraft(
  assignment: JudgeAssignmentDetail,
  draft: ScoreDraft,
  comments: ScoreComments,
) {
  return assignment.rubric.flatMap((criterion) => {
    const value = draft[criterion.criterionId];
    if (!Number.isInteger(value) || value! < 1 || value! > 10) return [];
    return [
      {
        criterionId: criterion.criterionId,
        value: value!,
        comment: comments[criterion.criterionId]?.trim() || null,
      },
    ];
  });
}

export function averageSelectedScores(draft: ScoreDraft): number | null {
  const values = Object.values(draft).filter(
    (value): value is number => Number.isInteger(value) && value! >= 1 && value! <= 10,
  );
  if (values.length === 0) return null;
  return (
    Math.round((values.reduce((total, value) => total + value, 0) / values.length) * 100) / 100
  );
}

export function isDirectPdfUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.pathname.toLowerCase().endsWith(".pdf");
  } catch {
    return false;
  }
}

export function canEmbedLink(link: JudgeAssignmentDetail["submission"]["links"][number]): boolean {
  return link.checkStatus === "PUBLIC_OK" && isDirectPdfUrl(link.url);
}

export function linkStatusLabel(
  status: JudgeAssignmentDetail["submission"]["links"][number]["checkStatus"],
) {
  switch (status) {
    case "PUBLIC_OK":
      return "Đường dẫn đã kiểm tra công khai";
    case "PRIVATE":
      return "Đường dẫn hiện riêng tư";
    case "BLOCKED_DOMAIN":
      return "Tên miền không được phép";
    case "UNREACHABLE":
      return "Không truy cập được đường dẫn";
  }
}
