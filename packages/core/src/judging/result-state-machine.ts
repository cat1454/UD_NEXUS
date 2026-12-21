import { z } from "zod";

import { ApiError } from "../api/errors";

export const COMPETITION_RESULT_STATUSES = ["STAGED", "PUBLISHED"] as const;
export type CompetitionResultStatus = (typeof COMPETITION_RESULT_STATUSES)[number];
export const COMPETITION_RESULT_OUTCOMES = ["AWARDED", "ADVANCED", "ELIMINATED"] as const;
export type CompetitionResultOutcome = (typeof COMPETITION_RESULT_OUTCOMES)[number];
/** Mức giải BTC chọn cho đội đạt giải (#359): viền vàng, bạc, đồng trên trang chủ; `null` khi không xếp hạng. */
export const COMPETITION_RESULT_MEDALS = ["GOLD", "SILVER", "BRONZE"] as const;
export type CompetitionResultMedal = (typeof COMPETITION_RESULT_MEDALS)[number];
export const COMPETITION_RESULT_POST_CHOICES = ["NONE", "POST_TO_FEED", "ARCHIVE_PRIVATE"] as const;
export type CompetitionResultPostChoice = (typeof COMPETITION_RESULT_POST_CHOICES)[number];

const competitionResultTransitionSchema = z.object({
  currentStatus: z.enum(COMPETITION_RESULT_STATUSES),
  targetStatus: z.enum(COMPETITION_RESULT_STATUSES),
  action: z.enum(["editDraft", "publish", "postChoice"]),
  outcome: z.enum(COMPETITION_RESULT_OUTCOMES).optional(),
  currentPostChoice: z.enum(COMPETITION_RESULT_POST_CHOICES).optional(),
  newPostChoice: z.enum(["POST_TO_FEED", "ARCHIVE_PRIVATE"]).optional(),
  requirementsMet: z.boolean().optional(),
});
export type CompetitionResultTransitionInput = z.infer<typeof competitionResultTransitionSchema>;

/** Checks result status independently from outcome and post-choice; caller authorizes actor and persists. */
export function transitionCompetitionResult(
  input: CompetitionResultTransitionInput,
): CompetitionResultStatus {
  const parsed = competitionResultTransitionSchema.safeParse(input);
  if (!parsed.success)
    throw new ApiError("VALIDATION_ERROR", {
      hint: "Kiểm tra trạng thái, hành động và điều kiện chuyển đổi.",
    });
  const {
    currentStatus,
    targetStatus,
    action,
    outcome,
    currentPostChoice,
    newPostChoice,
    requirementsMet,
  } = parsed.data;

  if (action === "editDraft") {
    if (currentStatus !== "STAGED" || targetStatus !== "STAGED" || requirementsMet !== true)
      throw new ApiError("CONFLICT");
    return "STAGED";
  }
  if (action === "publish") {
    if (currentStatus !== "STAGED" || targetStatus !== "PUBLISHED" || requirementsMet !== true)
      throw new ApiError("CONFLICT");
    return "PUBLISHED";
  }
  if (
    currentStatus !== "PUBLISHED" ||
    targetStatus !== "PUBLISHED" ||
    requirementsMet !== true ||
    outcome !== "ELIMINATED" ||
    currentPostChoice !== "NONE" ||
    newPostChoice === undefined
  ) {
    throw new ApiError("CONFLICT");
  }
  return "PUBLISHED";
}
