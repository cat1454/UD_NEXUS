import { apiRoute } from "@/lib/api/route";
import {
  createReviewJudgeFacultyHandler,
  reviewJudgeFacultyDeps,
} from "@/lib/judging/faculty-review-handler";
import { reviewJudgeFacultyEndpoint } from "@/lib/judging/faculty-review-endpoints";

export const PUT = apiRoute(
  reviewJudgeFacultyEndpoint,
  createReviewJudgeFacultyHandler(reviewJudgeFacultyDeps),
);
