import { z } from "zod";

import { ApiError } from "../api/errors";

export const COMPETITION_STATUSES = [
  "DRAFT",
  "PUBLISHED",
  "JUDGING",
  "RESULTS_STAGED",
  "RESULTS_PUBLISHED",
  "ARCHIVED",
] as const;
export type CompetitionStatus = (typeof COMPETITION_STATUSES)[number];

const competitionTransitionSchema = z.object({
  currentStatus: z.enum(COMPETITION_STATUSES),
  targetStatus: z.enum(COMPETITION_STATUSES),
  action: z.enum(["publish", "openJudging", "stageResults", "publishResults", "archive"]),
  requirementsMet: z.boolean().optional(),
});
export type CompetitionTransitionInput = z.infer<typeof competitionTransitionSchema>;

/** Checks one competition transition. Actor authorization and persisted facts belong to the caller. */
export function transitionCompetition(input: CompetitionTransitionInput): CompetitionStatus {
  const parsed = competitionTransitionSchema.safeParse(input);
  if (!parsed.success)
    throw new ApiError("VALIDATION_ERROR", {
      hint: "Kiểm tra trạng thái, hành động và điều kiện chuyển đổi.",
    });
  const { currentStatus, targetStatus, action, requirementsMet } = parsed.data;

  const guardedTargets: Partial<
    Record<typeof action, readonly [CompetitionStatus, CompetitionStatus]>
  > = {
    publish: ["DRAFT", "PUBLISHED"],
    openJudging: ["PUBLISHED", "JUDGING"],
  };
  if (action === "publish" || action === "openJudging") {
    const [from, to] = guardedTargets[action]!;
    if (currentStatus !== from || targetStatus !== to || requirementsMet !== true)
      throw new ApiError("CONFLICT");
    return to;
  }

  const transitions = {
    stageResults: ["JUDGING", "RESULTS_STAGED"],
    publishResults: ["RESULTS_STAGED", "RESULTS_PUBLISHED"],
    archive: ["RESULTS_PUBLISHED", "ARCHIVED"],
  } as const satisfies Record<typeof action, readonly [CompetitionStatus, CompetitionStatus]>;
  const [from, to] = transitions[action];
  if (currentStatus !== from || targetStatus !== to || requirementsMet !== true)
    throw new ApiError("CONFLICT");
  return to;
}
