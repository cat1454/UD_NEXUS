import { apiRoute } from "@/lib/api/route";
import { configureRoundMentoringEndpoint } from "@/lib/mentoring/endpoints";
import {
  createConfigureRoundMentoringHandler,
  mentoringHandlersDeps,
} from "@/lib/mentoring/handlers";

export const PATCH = apiRoute(
  configureRoundMentoringEndpoint,
  createConfigureRoundMentoringHandler(mentoringHandlersDeps),
);
