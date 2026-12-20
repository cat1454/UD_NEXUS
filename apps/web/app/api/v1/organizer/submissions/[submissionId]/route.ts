import { apiRoute } from "@/lib/api/route";
import { readReviewEndpoint } from "@/lib/organizer/review-endpoints";
import { reviewHandlers } from "@/lib/organizer/review-handlers";
export const GET = apiRoute(readReviewEndpoint, reviewHandlers().get);
