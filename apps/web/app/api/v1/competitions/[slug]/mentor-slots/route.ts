import { apiRoute, type RouteHandlerContext } from "@/lib/api/route";
import { mentoringHandlersDeps } from "@/lib/mentoring/handlers";
import { listAvailableMentorSlotsEndpoint } from "@/lib/mentoring/team-endpoints";
import { createListAvailableMentorSlotsHandler } from "@/lib/mentoring/team-handlers";

const listAvailableMentorSlots = apiRoute(
  listAvailableMentorSlotsEndpoint,
  createListAvailableMentorSlotsHandler(mentoringHandlersDeps),
);

// API-42 (T-094). Next buộc các đoạn động cùng cấp trùng tên nên thư mục phải là [slug] như API-17;
// giá trị ở đây là competitionId (UUID), sai định dạng trả 400.
export function GET(request: Request, { params }: RouteHandlerContext): Promise<Response> {
  return listAvailableMentorSlots(request, {
    params: params.then(({ slug }) => ({ competitionId: slug })),
  });
}
