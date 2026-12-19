// Job của Phiên ghép đội (T-068, QT4, N02): SCHEDULED → COLLECTING lúc bắt đầu, hết 2 phút
// COLLECTING → MATCHING → DISCUSSING (có phòng) hoặc POSTPONED (không ghép được phòng nào).
// Đăng ký hợp lệ mà chưa có phòng nhận cờ has_priority cho đợt 20:05 hoặc phiên sau.
// Chuyển phòng DISCUSSING → CHOOSING → CLOSED và chốt kết quả thuộc T-098; kết thúc sớm
// (ENDED_EARLY) do Realtime ghi (T-071).
import { randomBytes } from "node:crypto";

import {
  DROP_COLLECTING_MS,
  DROP_TRIAL_MATCHING_MS,
  DROP_DISCUSSION_MS,
  DROP_CHOICE_MS,
  DROP_TRIAL_DURATION_MS,
  assignDropAliases,
  matchDropSession,
  type DropMatchResult,
  type DropRegistration,
  type DropRoomPlan,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";
import type { Queue } from "bullmq";
import { z } from "zod";

import { defineJob, type JobDefinition } from "../job-registry";
import type { Logger } from "../logger";
import { scheduleJob, type ScheduleStatus } from "../schedule";
import type { StartupSweep } from "../startup-sweep";

import { loadRegistrations, toMatchingRegistration } from "./matching-input";

type Tx = Prisma.TransactionClient;

/** Cửa sổ nhận và xác nhận nhận định (QT4). */
export const COLLECTING_MS = DROP_COLLECTING_MS;
/** Thời gian thảo luận trong phòng (QT5). */
export const DISCUSSION_MS = DROP_DISCUSSION_MS;
/** Thời gian chọn cuối phiên sau thảo luận (QT5). */
export const CHOICE_MS = DROP_CHOICE_MS;
/** Quét bù hẹn job cho phiên bắt đầu trong khoảng này; phiên xa hơn được hẹn ở lượt quét sau. */
export const SWEEP_HORIZON_MS = 24 * 60 * 60_000;
/** Chu kỳ quét lặp lại, để phiên mới tạo khi Worker đang chạy cũng được hẹn kịp. */
export const SWEEP_EVERY_MS = 60_000;
/** Mục tiêu ghép xong ≤ 30 giây với 1.000 nhận định (06-phien-ghep-doi-test-cases.md mục 1). */
const MATCHING_TRANSACTION = { maxWait: 5_000, timeout: 30_000 } as const;

// API-88 tính mốc thảo luận từ giờ hẹn, kể cả khi Worker chạy muộn.
const trialDiscussionAt = (start: Date) =>
  new Date(matchAt(start).getTime() + DROP_TRIAL_MATCHING_MS);

export const OPEN_JOB = "drop-session-open";
export const MATCH_JOB = "drop-session-match";
export const SWEEP_JOB = "drop-session-sweep";

/** Phiên còn cần Worker xử lý; MATCHING là lần ghép trước dừng giữa chừng. */
const PENDING_STATUSES = ["SCHEDULED", "COLLECTING", "MATCHING"];

export interface DropSessionJobDeps {
  readonly prisma: () => PrismaClient;
  /** Hàng đợi tạo sau registry (job-runtime.ts) nên lấy lười. */
  readonly queue: () => Queue;
  readonly logger: Logger;
  readonly now?: () => Date;
  /** Sinh random_seed; test truyền giá trị cố định. */
  readonly newSeed?: () => bigint;
}

export function openJobId(sessionId: string): string {
  return `${OPEN_JOB}-${sessionId}`;
}

export function matchJobId(sessionId: string): string {
  return `${MATCH_JOB}-${sessionId}`;
}

export function matchAt(startsAt: Date): Date {
  return new Date(startsAt.getTime() + COLLECTING_MS);
}

/** Số dương 63 bit, vừa BIGINT của drop_sessions.random_seed. */
function randomSeed(): bigint {
  return BigInt.asUintN(63, randomBytes(8).readBigUInt64BE());
}

const sessionData = z.object({ sessionId: z.uuid() });

/**
 * Khóa dòng phiên tới hết transaction bằng một UPDATE không đổi gì, chỉ khi phiên còn ở `status`.
 * Lượt chạy song song (thử lại, quét bù) chờ tại đây; khi được chạy, điều kiện WHERE được xét lại
 * nên thấy phiên đã đổi trạng thái và dừng. Dùng Prisma thay SQL thô để theo đúng schema của client.
 */
async function lockSessionIn(tx: Tx, sessionId: string, status: string): Promise<boolean> {
  const { count } = await tx.dropSession.updateMany({
    where: { id: sessionId, status },
    data: { status },
  });
  return count > 0;
}

export function createDropSessionJobs(deps: DropSessionJobDeps) {
  const now = deps.now ?? (() => new Date());
  const newSeed = deps.newSeed ?? randomSeed;

  const openJob = defineJob({
    name: OPEN_JOB,
    schema: sessionData,
    handle: async ({ sessionId }, context) => {
      const session = await deps.prisma().dropSession.findUnique({
        where: { id: sessionId },
        select: {
          status: true,
          startsAt: true,
          isTrial: true,
          competition: { select: { status: true } },
        },
      });
      if (session === null || session.status !== "SCHEDULED") return;
      // API-83 stores official sessions while a competition is DRAFT. Re-arm the same job until
      // publication instead of opening a session that API-45 still hides from participants.
      if (session.competition.status === "DRAFT" && !session.isTrial) {
        await context.postpone(new Date(now().getTime() + SWEEP_EVERY_MS));
      }
      // BTC dời giờ bắt đầu muộn hơn sau khi đã hẹn job.
      if (now() < session.startsAt) await context.postpone(session.startsAt);
      const { count } = await deps.prisma().dropSession.updateMany({
        where: { id: sessionId, status: "SCHEDULED" },
        data: { status: "COLLECTING" },
      });
      if (count > 0) {
        deps.logger.info("[worker] Phiên: SCHEDULED → COLLECTING", {
          refs: { session: sessionId },
        });
      }
    },
  });

  const matchJob = defineJob({
    name: MATCH_JOB,
    schema: sessionData,
    handle: async ({ sessionId }, context) => {
      const next = await beginMatching(sessionId);
      if (next === null) return;
      if (next !== "READY") await context.postpone(next);
      const result = await deps
        .prisma()
        .$transaction((tx) => runMatching(tx, sessionId), MATCHING_TRANSACTION);
      if (result instanceof Date) return context.postpone(result);
      if (result !== null) {
        deps.logger.info(
          `[worker] Phiên: MATCHING → ${result.status}, ${result.rooms.length} phòng, ` +
            `${result.unmatchedRegistrationIds.length} chưa ghép, ${result.excluded.length} bị loại`,
          { refs: { session: sessionId } },
        );
      }
    },
  });

  /**
   * Transaction 1: COLLECTING (hoặc SCHEDULED nếu mất job mở phiên) → MATCHING, chốt random_seed.
   * Từ đây API ngừng nhận xác nhận. Trả "READY" khi đã sang hoặc đang ở MATCHING, mốc cần chạy lại nếu
   * đang chờ hết thời gian thu thập, `null` khi phiên không còn cần ghép.
   */
  async function beginMatching(sessionId: string): Promise<"READY" | Date | null> {
    return deps.prisma().$transaction(async (tx) => {
      const session = await tx.dropSession.findUnique({
        where: { id: sessionId },
        select: {
          status: true,
          startsAt: true,
          randomSeed: true,
          isTrial: true,
          competition: { select: { status: true } },
        },
      });
      if (session === null || !PENDING_STATUSES.includes(session.status)) return null;
      if (session.competition.status === "DRAFT" && !session.isTrial)
        return new Date(now().getTime() + SWEEP_EVERY_MS);
      if (now() < matchAt(session.startsAt)) return matchAt(session.startsAt);
      if (session.status !== "MATCHING") {
        // Có điều kiện trạng thái: lượt khác vừa chuyển trước thì giữ hạt giống của lượt đó.
        await tx.dropSession.updateMany({
          where: { id: sessionId, status: session.status },
          data: { status: "MATCHING", randomSeed: session.randomSeed ?? newSeed() },
        });
      }
      return "READY";
    });
  }

  /** Transaction 2: ghép, ghi phòng và người tham gia, gắn cờ ưu tiên, kết phiên (Pha 3). */
  async function runMatching(tx: Tx, sessionId: string): Promise<DropMatchResult | Date | null> {
    if (!(await lockSessionIn(tx, sessionId, "MATCHING"))) return null;
    const {
      randomSeed: seed,
      isTrial,
      startsAt,
      postponedReason,
      rooms,
    } = await tx.dropSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: {
        randomSeed: true,
        isTrial: true,
        startsAt: true,
        postponedReason: true,
        rooms: { take: 1, select: { id: true } },
      },
    });
    if (seed === null) throw new Error(`Phiên ${sessionId} ở MATCHING mà chưa có random_seed`);

    const at = now();
    const openedAt = isTrial ? trialDiscussionAt(startsAt) : at;
    if (isTrial && at.getTime() >= startsAt.getTime() + DROP_TRIAL_DURATION_MS) {
      await tx.dropSession.update({
        where: { id: sessionId },
        data: { status: "CLOSED", closedAt: at },
      });
      return null;
    }
    // Kết quả đã được ghi nguyên tử trong lần ghép trước. Chỉ mở phiên, không ghép lại.
    if (isTrial && (rooms.length > 0 || postponedReason !== null)) {
      if (at < openedAt) return openedAt;
      await tx.dropSession.update({
        where: { id: sessionId },
        data:
          rooms.length > 0
            ? { status: "DISCUSSING", matchedAt: openedAt }
            : { status: "POSTPONED" },
      });
      return null;
    }
    const registrations = (await loadRegistrations(tx, sessionId)).map((row) =>
      toMatchingRegistration(row, at),
    );
    // alias_blocks chưa có bảng (U11, T-101); thêm vào đây khi có.
    const result = matchDropSession({ registrations, aliasBlocks: [] }, seed);

    const byId = new Map(registrations.map((reg) => [reg.id, reg]));
    for (const [index, plan] of result.rooms.entries()) {
      await createRoom(tx, sessionId, plan, byId, {
        seed,
        isTrial,
        roomKey: `${sessionId}:${index}`,
        openedAt,
      });
    }
    if (result.unmatchedRegistrationIds.length > 0) {
      await tx.dropRegistration.updateMany({
        where: { id: { in: [...result.unmatchedRegistrationIds] } },
        data: { hasPriority: true },
      });
    }
    // Trả giờ hẹn ra ngoài transaction để BullMQ dời job sau khi đã commit.
    if (isTrial && now() < openedAt) {
      if (result.status === "POSTPONED") {
        await tx.dropSession.update({
          where: { id: sessionId },
          data: { postponedReason: result.postponedReason },
        });
      }
      return openedAt;
    }
    await tx.dropSession.update({
      where: { id: sessionId },
      data:
        result.status === "DISCUSSING"
          ? { status: "DISCUSSING", matchedAt: openedAt }
          : { status: "POSTPONED", postponedReason: result.postponedReason },
    });
    return result;
  }

  async function sweep(queue: Queue): Promise<number> {
    const current = now();
    const sessions = await deps.prisma().dropSession.findMany({
      where: {
        status: { in: PENDING_STATUSES },
        startsAt: { lte: new Date(current.getTime() + SWEEP_HORIZON_MS) },
        OR: [{ competition: { status: { not: "DRAFT" } } }, { isTrial: true }],
      },
      select: { id: true, status: true, startsAt: true },
    });
    let scheduled = 0;
    const count = (status: ScheduleStatus) => {
      if (status === "SCHEDULED" || status === "RESCHEDULED") scheduled += 1;
    };
    for (const session of sessions) {
      if (session.status === "SCHEDULED") {
        count(
          await scheduleJob(
            queue,
            {
              name: OPEN_JOB,
              data: { sessionId: session.id },
              runAt: session.startsAt,
              jobId: openJobId(session.id),
            },
            current,
          ),
        );
      }
      count(
        await scheduleJob(
          queue,
          {
            name: MATCH_JOB,
            data: { sessionId: session.id },
            runAt: matchAt(session.startsAt),
            jobId: matchJobId(session.id),
          },
          current,
        ),
      );
    }
    return scheduled;
  }

  const sweepJob = defineJob({
    name: SWEEP_JOB,
    schema: z.object({}).loose(),
    handle: async () => {
      const scheduled = await sweep(deps.queue());
      if (scheduled > 0) deps.logger.info(`[worker] Quét phiên ghép đội: hẹn ${scheduled} job`);
    },
  });

  const startupSweep: StartupSweep = {
    name: "drop-sessions",
    run: ({ queue }) => sweep(queue),
  };

  const jobs: readonly JobDefinition<unknown>[] = [openJob, matchJob, sweepJob];
  return { jobs, startupSweep, sweep };
}

interface RoomContext {
  readonly seed: bigint;
  readonly isTrial: boolean;
  readonly roomKey: string;
  readonly openedAt: Date;
}

async function createRoom(
  tx: Tx,
  sessionId: string,
  plan: DropRoomPlan,
  registrations: ReadonlyMap<string, DropRegistration>,
  { seed, roomKey, openedAt, isTrial }: RoomContext,
): Promise<void> {
  const discussionEndsAt = new Date(openedAt.getTime() + DISCUSSION_MS);
  const room = await tx.dropRoom.create({
    data: {
      sessionId,
      ...(isTrial ? { createdAt: openedAt } : {}),
      kind: plan.kind,
      teamId: plan.teamId,
      discussionEndsAt,
      choiceEndsAt: new Date(discussionEndsAt.getTime() + CHOICE_MS),
    },
    select: { id: true },
  });
  const aliases = assignDropAliases(
    plan.participants.map((participant) => ({
      axis:
        participant.registrationId === null
          ? null
          : (registrations.get(participant.registrationId)?.primaryAxis ?? null),
    })),
    seed,
    roomKey,
  );
  await tx.dropParticipant.createMany({
    data: plan.participants.map((participant, index) => ({
      sessionId,
      roomId: room.id,
      userId: participant.userId,
      registrationId: participant.registrationId,
      side: participant.side,
      alias: aliases[index] ?? "",
      isDecider: participant.isDecider,
      joinedAt: openedAt,
    })),
  });
}
