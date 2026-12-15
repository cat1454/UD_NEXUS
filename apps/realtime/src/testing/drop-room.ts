// Dữ liệu và thao tác client cho test tích hợp phòng thảo luận (T-070, T-071). Chỉ import từ test.
import { randomUUID } from "node:crypto";

import {
  CONSENT_POLICY_VERSION,
  DROP_EVENTS,
  DROP_NAMESPACE,
  type DropRoomDetail,
  type SocketErrorBody,
} from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import type { Socket as ClientSocket } from "socket.io-client";
import { expect } from "vitest";

import {
  EVENT_TIMEOUT_MS,
  connect,
  connectOutcome,
  createSession,
  type RunningNode,
  type SessionOverrides,
} from "./harness";

export const DISCUSSION_MS = 8 * 60_000;
const CHOICE_MS = 90_000;
/** Đủ để một sự kiện thừa (nếu có) tới nơi trước khi khẳng định là không nhận được. */
const SILENCE_MS = 300;
const ALIASES = ["Cú Công nghệ", "Sáo Kinh doanh", "Én Thiết kế"];

export interface PersonOptions extends SessionOverrides {
  readonly consentVersion?: string | null;
  readonly consentWithdrawn?: boolean;
  readonly anonRestrictedUntil?: Date;
}

export type Person = Awaited<ReturnType<typeof createSession>>;

export interface RoomOptions {
  readonly openedAt?: Date;
  readonly status?: string;
  readonly leftIndex?: number;
  readonly kind?: "ONE_ON_ONE" | "TEAM_CANDIDATE";
  /** Bộ câu hỏi gợi mở BTC soạn (competitions.drop_prompt_questions). */
  readonly questions?: readonly string[];
}

export type DropFixtures = Awaited<ReturnType<typeof createDropFixtures>>;

export async function createDropFixtures(prisma: PrismaClient) {
  let sessionCounter = 0;
  const universityId = (
    await prisma.university.create({ data: { code: "VKU", name: "Trường ĐH Việt - Hàn" } })
  ).id;
  const owner = await createSession(prisma);
  const unit = await prisma.organizerUnit.create({
    data: {
      universityId,
      name: "CLB Khởi nghiệp",
      unitType: "CLUB",
      contactUserId: owner.userId,
      contactName: "Đại diện",
      contactEmail: "clb@udn.vn",
    },
  });
  const competitionId = (
    await prisma.competition.create({
      data: {
        organizerUnitId: unit.id,
        slug: "khoi-nghiep-xanh",
        title: "Khởi nghiệp Xanh",
        template: "HACKATHON_48H",
        registrationDeadline: new Date("2027-01-01T12:00:00Z"),
        minTeamSize: 2,
        maxTeamSize: 4,
        createdById: owner.userId,
      },
    })
  ).id;

  async function createPerson(options: PersonOptions = {}) {
    const person = await createSession(prisma, options);
    const version = options.consentVersion === undefined ? CONSENT_POLICY_VERSION : null;
    const consentVersion = options.consentVersion ?? version;
    await prisma.user.update({
      where: { id: person.userId },
      data: {
        universityId,
        ...(options.anonRestrictedUntil === undefined
          ? {}
          : { accountStatus: "ANON_RESTRICTED", anonRestrictedUntil: options.anonRestrictedUntil }),
      },
    });
    if (consentVersion !== null) {
      await prisma.consentRecord.create({
        data: {
          userId: person.userId,
          purpose: "CHAT_HISTORY",
          policyVersion: consentVersion,
          grantedAt: new Date(),
          withdrawnAt: options.consentWithdrawn === true ? new Date() : null,
        },
      });
    }
    return person;
  }

  /**
   * Phòng như Worker tạo. Phòng 1-1: mỗi người một bản đăng ký. Phòng Đội–ứng viên: lần lượt là Trưởng nhóm,
   * ứng viên, rồi các thành viên thường không có bản đăng ký.
   */
  async function createRoom(people: readonly Person[], options: RoomOptions = {}) {
    sessionCounter += 1;
    const openedAt = options.openedAt ?? new Date();
    const discussionEndsAt = new Date(openedAt.getTime() + DISCUSSION_MS);
    const isTeamRoom = options.kind === "TEAM_CANDIDATE";
    await prisma.competition.update({
      where: { id: competitionId },
      data: { dropPromptQuestions: [...(options.questions ?? [])] },
    });
    const team = isTeamRoom
      ? await prisma.team.create({
          data: { competitionId, name: `Đội ${sessionCounter}`, source: "DIRECT" },
        })
      : null;
    const session = await prisma.dropSession.create({
      data: {
        competitionId,
        startsAt: new Date(Date.UTC(2026, 11, 1) + sessionCounter * 1000),
        status: "DISCUSSING",
        promptSnapshot: "Giảm rác thải nhựa trong ký túc xá.",
      },
    });
    const room = await prisma.dropRoom.create({
      data: {
        sessionId: session.id,
        kind: options.kind ?? "ONE_ON_ONE",
        teamId: team?.id,
        status: options.status ?? "DISCUSSING",
        discussionEndsAt,
        choiceEndsAt: new Date(discussionEndsAt.getTime() + CHOICE_MS),
      },
    });
    const participantIds: string[] = [];
    for (const [index, person] of people.entries()) {
      const isDecider = index < 2;
      const registersTeam = isTeamRoom && index === 0;
      const registration = isDecider
        ? await prisma.dropRegistration.create({
            data: {
              sessionId: session.id,
              userId: person.userId,
              kind: registersTeam ? "TEAM" : "INDIVIDUAL",
              teamId: registersTeam ? team?.id : null,
              universityId,
              statement: `Nhận định của người thứ ${index + 1}`,
              primaryAxis: "TECH_DATA",
              filterStatus: "ACCEPTED",
              confirmedAt: openedAt,
            },
          })
        : null;
      const participant = await prisma.dropParticipant.create({
        data: {
          sessionId: session.id,
          roomId: room.id,
          userId: person.userId,
          registrationId: registration?.id,
          side: !isTeamRoom ? "SOLO" : index === 1 ? "CANDIDATE" : "TEAM",
          alias: ALIASES[index]!,
          isDecider,
          leftAt: options.leftIndex === index ? new Date() : null,
        },
      });
      participantIds.push(participant.id);
    }
    return { roomId: room.id, participantIds, discussionEndsAt };
  }

  return { universityId, createPerson, createRoom };
}

export async function connectDrop(node: RunningNode, person: Person): Promise<ClientSocket> {
  const socket = connect(node, { token: person.token, namespace: DROP_NAMESPACE });
  expect(await connectOutcome(socket)).toBe("connected");
  return socket;
}

export function emit<T = Record<string, unknown>>(
  socket: ClientSocket,
  event: string,
  body: unknown,
): Promise<T & Partial<SocketErrorBody>> {
  return socket.timeout(EVENT_TIMEOUT_MS).emitWithAck(event, body) as Promise<
    T & Partial<SocketErrorBody>
  >;
}

export const join = (socket: ClientSocket, roomId: string) =>
  emit<DropRoomDetail>(socket, DROP_EVENTS.joinRoom, { roomId });

export const send = (
  socket: ClientSocket,
  roomId: string,
  text: string,
  clientMsgId: string = randomUUID(),
) => emit<{ messageId: string }>(socket, DROP_EVENTS.sendMessage, { roomId, clientMsgId, text });

export function collect<T>(socket: ClientSocket, event: string): T[] {
  const received: T[] = [];
  socket.on(event, (payload: T) => received.push(payload));
  return received;
}

export const silence = () => new Promise((resolve) => setTimeout(resolve, SILENCE_MS));
