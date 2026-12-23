import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient, OutboxEventModel } from "@ud-nexus/db";
import {
  sendCompetitionStaffInvitation,
  sendJudgeInvitation,
  sendMentorInvitation,
  sendOrganizerMemberInvitation,
  type Mailer,
} from "@ud-nexus/mailer";
import { z } from "zod";
import { saveInApp } from "../notifications/notify";
import type { Consumer } from "./poll";

const payloadSchema = z.strictObject({
  invitationId: z.uuid(),
});

export interface OrganizerInvitationConsumerDeps {
  readonly prisma: PrismaClient;
  readonly mailer: Mailer;
  readonly webOrigin: string;
  readonly now?: () => Date;
}

const DEFAULT_IN_APP_TITLE = "Bạn có lời mời vào Ban tổ chức";
const IN_APP_TITLES: Readonly<Record<string, string>> = {
  SEND_JUDGE_INVITATION: "Bạn có lời mời làm giám khảo",
  SEND_MENTOR_INVITATION: "Bạn có lời mời làm cố vấn chuyên môn",
  SEND_COMPETITION_STAFF_INVITATION: "Bạn có lời mời vào Ban tổ chức cuộc thi",
};

/** Chỉ ghi kênh trong ứng dụng vì thư mời đã là email. Không đưa token vào thông báo. */
async function notifyInvitee(
  prisma: PrismaClient,
  event: Readonly<OutboxEventModel>,
  input: { readonly email: string; readonly title: string; readonly targetName: string },
): Promise<void> {
  const users = await prisma.user.findMany({
    where: {
      anonymizedAt: null,
      OR: [
        { email: { equals: input.email, mode: "insensitive" } },
        { schoolEmail: { equals: input.email, mode: "insensitive" } },
      ],
    },
    select: { id: true },
  });
  const recipientIds = users.map(({ id }) => id);
  await saveInApp(
    prisma,
    event,
    {
      type: "INVITATION_RECEIVED",
      eventGroup: "ROLE_EVENTS",
      recipientIds,
      title: input.title,
      body: `${input.targetName}. Mở trang Lời mời của tôi để chấp nhận trước khi hết hạn.`,
      linkPath: "/invitations",
    },
    recipientIds,
  );
}

export function createOrganizerInvitationConsumer(deps: OrganizerInvitationConsumerDeps): Consumer {
  const now = deps.now ?? (() => new Date());
  const webOrigin = parseWebOrigin(deps.webOrigin);

  return async (event: Readonly<OutboxEventModel>) => {
    const payload = payloadSchema.parse(event.payload);
    if (
      (event.eventType !== "SEND_ORGANIZER_INVITATION" &&
        event.eventType !== "SEND_JUDGE_INVITATION" &&
        event.eventType !== "SEND_MENTOR_INVITATION" &&
        event.eventType !== "SEND_COMPETITION_STAFF_INVITATION") ||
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
        competition: { select: { title: true } },
      },
    });
    if (invitation === null) return;
    const isJudge = event.eventType === "SEND_JUDGE_INVITATION";
    const isMentor = event.eventType === "SEND_MENTOR_INVITATION";
    const isStaff = event.eventType === "SEND_COMPETITION_STAFF_INVITATION";
    const isCompetitionInvite = isJudge || isMentor || isStaff;
    if (isCompetitionInvite) {
      const expectedKind = isJudge ? "JUDGE" : isMentor ? "MENTOR" : "COMPETITION_STAFF";
      if (
        invitation.kind !== expectedKind ||
        invitation.competitionId === null ||
        invitation.organizerUnitId !== null ||
        invitation.competition === null
      )
        return;
    } else if (
      invitation.kind !== "ORGANIZER_MEMBER" ||
      invitation.organizerUnitId === null ||
      invitation.competitionId !== null ||
      invitation.memberRole === null ||
      invitation.organizerUnit === null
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
    if (isCompetitionInvite ? false : invitation.organizerUnit?.status !== "APPROVED") return;

    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const updated = await deps.prisma.invitation.updateMany({
      where: {
        id: invitation.id,
        status: "PENDING",
        revokedAt: null,
        expiresAt: { gt: now() },
        ...(isCompetitionInvite ? {} : { organizerUnit: { status: "APPROVED" } }),
      },
      data: { tokenHash },
    });
    if (updated.count !== 1) return;
    // Báo trong ứng dụng trước khi gửi thư, để thư lỗi hoặc vào Spam thì người có tài khoản vẫn thấy.
    await notifyInvitee(deps.prisma, event, {
      email: invitation.email,
      title: IN_APP_TITLES[event.eventType] ?? DEFAULT_IN_APP_TITLE,
      targetName: invitation.competition?.title ?? invitation.organizerUnit!.name,
    });
    const acceptUrl = new URL(`/invitations/${token}`, webOrigin);
    if (isJudge) {
      await sendJudgeInvitation(deps.mailer, {
        to: invitation.email,
        competitionTitle: invitation.competition!.title,
        acceptUrl: acceptUrl.toString(),
      });
    } else if (isMentor) {
      await sendMentorInvitation(deps.mailer, {
        to: invitation.email,
        competitionTitle: invitation.competition!.title,
        acceptUrl: acceptUrl.toString(),
      });
    } else if (isStaff) {
      await sendCompetitionStaffInvitation(deps.mailer, {
        to: invitation.email,
        competitionTitle: invitation.competition!.title,
        acceptUrl: acceptUrl.toString(),
      });
    } else {
      await sendOrganizerMemberInvitation(deps.mailer, {
        to: invitation.email,
        unitName: invitation.organizerUnit!.name,
        acceptUrl: acceptUrl.toString(),
      });
    }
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
