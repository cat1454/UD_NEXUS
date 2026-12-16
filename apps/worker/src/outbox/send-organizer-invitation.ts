import {
  deriveOrganizerInvitationToken,
  hashInvitationToken,
  type InvitationTokenKeyring,
} from "@ud-nexus/core";
import type { PrismaClient, OutboxEventModel } from "@ud-nexus/db";
import { sendOrganizerMemberInvitation, type Mailer } from "@ud-nexus/mailer";
import { z } from "zod";
import type { Consumer } from "./poll";

const payloadSchema = z.strictObject({
  invitationId: z.uuid(),
  keyVersion: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/),
});

export interface OrganizerInvitationConsumerDeps {
  readonly prisma: PrismaClient;
  readonly mailer: Mailer;
  readonly keyring: InvitationTokenKeyring;
  readonly webOrigin: string;
  readonly now?: () => Date;
}

export function createOrganizerInvitationConsumer(deps: OrganizerInvitationConsumerDeps): Consumer {
  const now = deps.now ?? (() => new Date());
  const webOrigin = parseWebOrigin(deps.webOrigin);

  return async (event: Readonly<OutboxEventModel>) => {
    const payload = payloadSchema.parse(event.payload);
    if (
      event.eventType !== "SEND_ORGANIZER_INVITATION" ||
      event.aggregateType !== "INVITATION" ||
      event.aggregateId !== payload.invitationId
    ) {
      z.never().parse(event.eventType);
    }

    const invitation = await deps.prisma.invitation.findUnique({
      where: { id: payload.invitationId },
      select: {
        id: true,
        kind: true,
        organizerUnitId: true,
        competitionId: true,
        email: true,
        memberRole: true,
        tokenHash: true,
        status: true,
        expiresAt: true,
        revokedAt: true,
        organizerUnit: { select: { name: true, status: true } },
      },
    });
    if (
      invitation === null ||
      invitation.kind !== "ORGANIZER_MEMBER" ||
      invitation.organizerUnitId === null ||
      invitation.competitionId !== null ||
      invitation.memberRole === null
    ) {
      return;
    }

    const current = now();
    if (invitation.status !== "PENDING" || invitation.revokedAt !== null) return;
    if (invitation.expiresAt <= current) {
      await deps.prisma.invitation.updateMany({
        where: { id: invitation.id, status: "PENDING", expiresAt: { lte: current } },
        data: { status: "EXPIRED" },
      });
      return;
    }
    if (invitation.organizerUnit?.status !== "APPROVED") return;

    const key = deps.keyring.keys.get(payload.keyVersion);
    if (key === undefined) throw new Error("Invitation token key version unavailable");
    const token = await deriveOrganizerInvitationToken({
      invitationId: invitation.id,
      keyVersion: payload.keyVersion,
      key,
    });
    if ((await hashInvitationToken(token)) !== invitation.tokenHash) {
      throw new Error("Invitation token integrity check failed");
    }

    const acceptUrl = new URL("/invitations/accept", webOrigin);
    acceptUrl.searchParams.set("token", token);
    await sendOrganizerMemberInvitation(deps.mailer, {
      to: invitation.email,
      unitName: invitation.organizerUnit.name,
      acceptUrl: acceptUrl.toString(),
    });
  };
}

function parseWebOrigin(value: string): URL {
  let origin: URL;
  try {
    origin = new URL(value);
  } catch {
    throw new Error("Invalid WEB_ORIGIN for organizer invitation delivery");
  }
  if (
    !["http:", "https:"].includes(origin.protocol) ||
    origin.username !== "" ||
    origin.password !== "" ||
    origin.search !== "" ||
    origin.hash !== ""
  ) {
    throw new Error("Invalid WEB_ORIGIN for organizer invitation delivery");
  }
  return origin;
}
