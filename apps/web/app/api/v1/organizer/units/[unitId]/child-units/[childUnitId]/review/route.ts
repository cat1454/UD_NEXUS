import { apiRoute } from "@/lib/api/route";
import { reviewChildUnitEndpoint } from "@/lib/organizer/child-units/endpoints";
import { createReviewChildUnitHandler } from "@/lib/organizer/child-units/handlers";

export const PATCH = apiRoute(reviewChildUnitEndpoint, createReviewChildUnitHandler());
