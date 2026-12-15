import { z } from "zod";

import { ApiError } from "../api/errors";

export const SUBMISSION_STATUSES = [
  "DRAFT",
  "SUBMITTED",
  "LINK_FIX_REQUIRED",
  "UNDER_REVIEW",
] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

const submissionTransitionSchema = z.object({
  currentStatus: z.enum(SUBMISSION_STATUSES),
  targetStatus: z.enum(SUBMISSION_STATUSES),
  action: z.enum(["submit", "resubmit", "requestLinkFix", "fixLink", "beginReview"]),
  requirementsMet: z.boolean().optional(),
  deadlineOpen: z.boolean().optional(),
  linkFixWindowOpen: z.boolean().optional(),
});
export type SubmissionTransitionInput = z.infer<typeof submissionTransitionSchema>;

/** Checks submission transition topology and supplied guard facts; caller owns actor and DB checks. */
export function transitionSubmission(input: SubmissionTransitionInput): SubmissionStatus {
  const parsed = submissionTransitionSchema.safeParse(input);
  if (!parsed.success)
    throw new ApiError("VALIDATION_ERROR", {
      hint: "Kiểm tra trạng thái, hành động và điều kiện chuyển đổi.",
    });
  const { currentStatus, targetStatus, action, requirementsMet, deadlineOpen, linkFixWindowOpen } =
    parsed.data;

  switch (action) {
    case "submit":
      if (currentStatus !== "DRAFT" || targetStatus !== "SUBMITTED" || requirementsMet !== true)
        throw new ApiError("CONFLICT");
      if (deadlineOpen === undefined) throw new ApiError("CONFLICT");
      if (!deadlineOpen) throw new ApiError("DEADLINE_PASSED");
      return "SUBMITTED";
    case "resubmit":
      if (currentStatus !== "SUBMITTED" || targetStatus !== "SUBMITTED" || requirementsMet !== true)
        throw new ApiError("CONFLICT");
      if (deadlineOpen === undefined) throw new ApiError("CONFLICT");
      if (!deadlineOpen) throw new ApiError("DEADLINE_PASSED");
      return "SUBMITTED";
    case "requestLinkFix":
      if (
        currentStatus !== "SUBMITTED" ||
        targetStatus !== "LINK_FIX_REQUIRED" ||
        requirementsMet !== true
      )
        throw new ApiError("CONFLICT");
      return "LINK_FIX_REQUIRED";
    case "fixLink":
      if (
        currentStatus !== "LINK_FIX_REQUIRED" ||
        targetStatus !== "SUBMITTED" ||
        requirementsMet !== true
      )
        throw new ApiError("CONFLICT");
      if (linkFixWindowOpen === undefined) throw new ApiError("CONFLICT");
      if (!linkFixWindowOpen) throw new ApiError("LINK_FIX_WINDOW_CLOSED");
      return "SUBMITTED";
    case "beginReview":
      if (
        targetStatus !== "UNDER_REVIEW" ||
        (currentStatus !== "SUBMITTED" && currentStatus !== "LINK_FIX_REQUIRED")
      ) {
        throw new ApiError("CONFLICT");
      }
      if (requirementsMet !== true) throw new ApiError("CONFLICT");
      return "UNDER_REVIEW";
  }
}
