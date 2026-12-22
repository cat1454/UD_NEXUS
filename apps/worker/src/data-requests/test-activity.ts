// Dữ liệu mẫu cho test trích xuất (T-045) và xóa tài khoản (T-046).
import type { PrismaClient } from "@ud-nexus/db";
import type { TestFactories } from "@ud-nexus/db/testing/factories";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Hai người cùng đội, cùng phòng, cùng kênh; mỗi người có nội dung riêng mang tiền tố của mình. */
export async function seedActivity(prisma: PrismaClient, factories: TestFactories, start: Date) {
  const at = (offsetMs: number) => new Date(start.getTime() + offsetMs);
  const university = await factories.university();
  const make = (key: string) =>
    factories.user({
      universityId: university.id,
      fullName: `${key} Họ Tên`,
      email: `${key}@example.com`,
      bio: `${key}-bio`,
    });
  const [me, peer] = [await make("me"), await make("peer")];
  const unit = await factories.organizerUnit({
    universityId: university.id,
    contactUserId: peer.id,
  });
  const competition = await factories.competition({
    organizerUnitId: unit.id,
    createdById: peer.id,
  });
  const round = (seq: number) =>
    prisma.round.create({
      data: {
        competitionId: competition.id,
        seq,
        name: `Vòng ${seq}`,
        opensAt: at(-10 * DAY),
        submissionDeadline: at(10 * DAY),
      },
    });
  const team = await prisma.team.create({
    data: { competitionId: competition.id, name: "Đội Sông Hàn", source: "DIRECT" },
  });
  const member = (userId: string, role: string, leftAt?: Date) =>
    prisma.teamMember.create({
      data: {
        teamId: team.id,
        competitionId: competition.id,
        universityId: university.id,
        userId,
        role,
        joinedAt: at(-9 * DAY),
        leftAt: leftAt ?? null,
      },
    });
  await member(peer.id, "LEADER");
  await member(me.id, "MEMBER", at(-2 * DAY));

  // Vòng 1 nộp khi `me` còn trong đội; vòng 2 đội lập sau khi `me` rời.
  const first = await prisma.submission.create({
    data: {
      teamId: team.id,
      roundId: (await round(1)).id,
      status: "SUBMITTED",
      currentVersionNo: 3,
      submittedVersionNo: 2,
      submittedAt: at(-3 * DAY),
      submittedById: peer.id,
    },
  });
  const second = await prisma.submission.create({
    data: { teamId: team.id, roundId: (await round(2)).id, createdAt: at(-DAY) },
  });
  const version = (submissionId: string, versionNo: number, createdById: string, text: string) =>
    prisma.submissionVersion.create({
      data: { submissionId, versionNo, createdById, source: "MANUAL", content: { text } },
    });
  await version(first.id, 1, me.id, "me-draft");
  await version(first.id, 2, peer.id, "team-official");
  await version(first.id, 3, peer.id, "peer-later-draft");
  await version(second.id, 1, peer.id, "peer-after-leave");

  const session = await factories.dropSession({ competitionId: competition.id });
  const room = await prisma.dropRoom.create({
    data: {
      sessionId: session.id,
      kind: "ONE_ON_ONE",
      discussionEndsAt: at(-HOUR),
      choiceEndsAt: at(-HOUR),
    },
  });
  const connection = await prisma.savedConnection.create({
    data: { roomId: room.id, createdAt: start, expiresAt: at(7 * DAY) },
  });
  const post = await prisma.feedPost.create({ data: { authorId: me.id, body: "me-post" } });
  const comment = await prisma.feedComment.create({
    data: { postId: post.id, authorId: peer.id, directionTag: "RISK", body: "peer-comment" },
  });
  await prisma.feedComment.create({
    data: { postId: post.id, authorId: me.id, directionTag: "RISK", body: "me-comment" },
  });
  const feedConnection = await prisma.feedConnection.create({
    data: {
      postId: post.id,
      commentId: comment.id,
      posterId: me.id,
      commenterId: peer.id,
      requesterId: peer.id,
      status: "OPEN",
      requestExpiresAt: at(DAY),
      openedAt: start,
      expiresAt: at(3 * DAY),
      revealDeadline: at(4 * DAY),
    },
  });
  for (const [key, user] of [
    ["me", me],
    ["peer", peer],
  ] as const) {
    const participant = await prisma.dropParticipant.create({
      data: {
        roomId: room.id,
        sessionId: session.id,
        userId: user.id,
        alias: `${key}-alias`,
        side: "SOLO",
        isDecider: true,
      },
    });
    for (const [label, purgeAfter] of [
      ["live", at(DAY)],
      ["expired", at(-1)],
    ] as const) {
      await prisma.dropMessage.create({
        data: {
          roomId: room.id,
          participantId: participant.id,
          kind: "USER",
          body: `${key}-room-${label}`,
          purgeAfter,
        },
      });
      await prisma.savedConnectionMessage.create({
        data: {
          connectionId: connection.id,
          participantId: participant.id,
          body: `${key}-saved-${label}`,
          purgeAfter,
        },
      });
      await prisma.feedConnectionMessage.create({
        data: {
          connectionId: feedConnection.id,
          senderId: user.id,
          body: `${key}-feed-${label}`,
          purgeAfter,
        },
      });
    }
    await prisma.takeawayCard.create({
      data: { userId: user.id, roomId: room.id, prompt: "Đề", ownStatement: `${key}-card` },
    });
  }
  return { me, peer, team, competition, room, post, feedConnection, firstSubmission: first };
}
