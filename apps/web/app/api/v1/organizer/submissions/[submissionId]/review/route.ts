import { apiRoute } from "@/lib/api/route";
import { writeReviewEndpoint } from "@/lib/organizer/review-endpoints";
import { reviewHandlers } from "@/lib/organizer/review-handlers";
export const PUT = apiRoute(writeReviewEndpoint, reviewHandlers().put);
