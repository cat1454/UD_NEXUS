import { createHash } from "node:crypto";
import { ApiError } from "@ud-nexus/core";
import { getPrisma } from "@/lib/db";
import type { ApiHandler } from "@/lib/api/route";
import type { previewOrganizerInvitationEndpoint } from "./endpoints";
export const previewOrganizerInvitation: ApiHandler<
  typeof previewOrganizerInvitationEndpoint
> = async ({ params }) => {
  const invitation = await getPrisma().invitation.findUnique({
    where: { tokenHash: createHash("sha256").update(params.token).digest("hex") },
    select: {
      kind: true,
      status: true,
      revokedAt: true,
      expiresAt: true,
      organizerUnit: { select: { name: true } },
    },
  });
  if (
    !invitation ||
    invitation.kind !== "ORGANIZER_MEMBER" ||
    invitation.status !== "PENDING" ||
    invitation.revokedAt ||
    invitation.expiresAt <= new Date() ||
    !invitation.organizerUnit
  )
    throw new ApiError("INVITATION_INVALID");
  return Response.json({
    kind: "ORGANIZER_MEMBER",
    targetName: invitation.organizerUnit.name,
    expiresAt: invitation.expiresAt.toISOString(),
  });
};
