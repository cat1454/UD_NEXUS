import { getPrisma } from "@/lib/db";
import { isUuidString } from "@/lib/teams/view-models";

import { readableBy } from "./read-scope";

/** Kiểm quyền ở máy chủ để người ngoài thấy trang 404 chung thay vì khung hồ sơ trống (SC-43). */
export async function canReadProject(userId: string, projectId: string): Promise<boolean> {
  if (!isUuidString(projectId)) return false;
  const project = await getPrisma().researchProject.findFirst({
    where: { id: projectId, ...readableBy(userId) },
    select: { id: true },
  });
  return project !== null;
}
