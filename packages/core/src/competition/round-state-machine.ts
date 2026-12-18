import { z } from "zod";

import { ApiError } from "../api/errors";

export const ROUND_STATUSES = ["UPCOMING", "OPEN", "CLOSED", "JUDGING", "DONE"] as const;
export type RoundStatus = (typeof ROUND_STATUSES)[number];

const roundTransitionSchema = z.object({
  currentStatus: z.enum(ROUND_STATUSES),
  targetStatus: z.enum(ROUND_STATUSES),
  requirementsMet: z.boolean(),
});
export type RoundTransitionInput = z.infer<typeof roundTransitionSchema>;

const roundTransitions: Partial<Record<RoundStatus, RoundStatus>> = {
  UPCOMING: "OPEN",
  OPEN: "CLOSED",
  CLOSED: "JUDGING",
  JUDGING: "DONE",
};

/** Checks a single forward round transition. Persisted guards and authorization belong to the caller. */
export function transitionRound(input: RoundTransitionInput): RoundStatus {
  const parsed = roundTransitionSchema.safeParse(input);
  if (!parsed.success) {
    throw new ApiError("VALIDATION_ERROR", {
      hint: "Kiểm tra trạng thái và điều kiện chuyển vòng.",
    });
  }

  const { currentStatus, targetStatus, requirementsMet } = parsed.data;
  if (roundTransitions[currentStatus] !== targetStatus || !requirementsMet) {
    throw new ApiError("CONFLICT");
  }
  return targetStatus;
}
