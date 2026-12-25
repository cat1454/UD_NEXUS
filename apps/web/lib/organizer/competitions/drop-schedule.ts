// Lịch Phiên ghép đội chính của một cuộc thi (API-83, API-84, N01): kiểm hạn và thay lịch.
import { ApiError } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

/** Đợt bổ sung (batch 1) mở sau đợt chính 5 phút. */
const SECOND_BATCH_DELAY_MS = 5 * 60_000;

export interface DropScheduleItem {
  readonly startsAt: string;
}

function scheduleField(message: string) {
  return { fields: [{ location: "body", field: "dropSchedule", message }] };
}

/** Hai đợt của mỗi phiên trong lịch. */
export function scheduledBatches(schedule: readonly DropScheduleItem[]) {
  return schedule.flatMap(({ startsAt }) =>
    [0, 1].map((batch) => ({
      startsAt: new Date(Date.parse(startsAt) + batch * SECOND_BATCH_DELAY_MS),
      batch,
    })),
  );
}

/** Đội ghép sau hạn nộp vòng 1 không còn vòng nào để nộp bài, nên phiên phải bắt đầu trước hạn đó. */
export function assertScheduleBeforeFirstDeadline(
  schedule: readonly DropScheduleItem[],
  firstDeadline: Date | undefined,
): void {
  if (firstDeadline === undefined) return;
  if (schedule.every(({ startsAt }) => Date.parse(startsAt) < firstDeadline.getTime())) return;
  throw new ApiError("VALIDATION_ERROR", {
    message: "Phiên ghép đội phải diễn ra trước hạn nộp bài của vòng 1.",
    hint: "Chọn ngày sớm hơn, để đội vừa ghép còn kịp nộp bài.",
    details: scheduleField("Chọn ngày trước hạn nộp bài của vòng 1."),
  });
}

interface ReplaceScheduleInput {
  readonly competitionId: string;
  readonly schedule: readonly DropScheduleItem[];
  /** Đề bài mới gửi kèm; vắng mặt thì dùng đề đang lưu. */
  readonly prompt: string | undefined;
  /** Cuộc thi đã phát hành: chỉ đổi các phiên sắp tới và phải còn ít nhất một phiên. */
  readonly isPublished: boolean;
  readonly now: Date;
}

const batchKey = (startsAt: Date, batch: number) => `${startsAt.toISOString()}:${batch}`;

/** Thay lịch phiên chính. Phiên đã có người đăng ký, có phòng hoặc đã mở thì không bỏ được. */
export async function replaceDropSchedule(
  tx: Prisma.TransactionClient,
  input: ReplaceScheduleInput,
): Promise<void> {
  const { competitionId, now, isPublished } = input;
  await tx.$queryRaw`
    SELECT id FROM drop_sessions
    WHERE competition_id = ${competitionId}::uuid AND is_trial = false
    ORDER BY id FOR UPDATE`;
  const all = await tx.dropSession.findMany({
    where: { competitionId, isTrial: false },
    include: { _count: { select: { registrations: true, rooms: true, participants: true } } },
  });
  // Sau khi phát hành, phiên đã qua là lịch sử: giữ nguyên, không bắt người gửi liệt kê lại.
  const editable = isPublished
    ? all.filter(({ status, startsAt }) => status === "SCHEDULED" && startsAt > now)
    : all;

  const desired = scheduledBatches(input.schedule);
  const wanted = new Set(desired.map((item) => batchKey(item.startsAt, item.batch)));
  const existing = new Set(all.map((item) => batchKey(item.startsAt, item.batch)));
  const added = desired.filter((item) => !existing.has(batchKey(item.startsAt, item.batch)));
  const removed = editable.filter((item) => !wanted.has(batchKey(item.startsAt, item.batch)));

  if (isPublished) assertPublishedSchedule(all.length - removed.length + added.length, added, now);
  for (const { status, _count } of removed) {
    if (status !== "SCHEDULED" || _count.registrations + _count.rooms + _count.participants > 0) {
      throw new ApiError("CONFLICT", {
        message: "Phiên này đã có người đăng ký hoặc đã mở nên không đổi lịch được.",
        hint: "Giữ phiên này và thêm phiên khác nếu cần.",
      });
    }
  }
  await tx.dropSession.deleteMany({ where: { id: { in: removed.map(({ id }) => id) } } });
  if (added.length === 0) return;

  const promptSnapshot = input.prompt ?? (await currentPrompt(tx, competitionId));
  if (!promptSnapshot) {
    throw new ApiError("VALIDATION_ERROR", {
      message: "Cuộc thi chưa có đề bài cho Phiên ghép đội.",
      hint: "Nhập đề bài trước rồi thêm phiên.",
    });
  }
  await tx.dropSession.createMany({
    data: added.map((item) => ({
      competitionId,
      ...item,
      isTrial: false,
      status: "SCHEDULED",
      promptSnapshot,
    })),
  });
}

function assertPublishedSchedule(
  remaining: number,
  added: readonly { readonly startsAt: Date }[],
  now: Date,
): void {
  if (remaining === 0) {
    throw new ApiError("CONFLICT", {
      message: "Cuộc thi đã phát hành cần ít nhất một Phiên ghép đội.",
      hint: "Chọn ngày mới cho phiên thay vì bỏ hẳn.",
    });
  }
  if (added.some(({ startsAt }) => startsAt <= now)) {
    throw new ApiError("VALIDATION_ERROR", {
      message: "Phiên ghép đội phải ở thời điểm sắp tới.",
      hint: "Chọn một ngày sau hôm nay.",
      details: scheduleField("Chọn một ngày sau hôm nay."),
    });
  }
}

async function currentPrompt(tx: Prisma.TransactionClient, competitionId: string) {
  const { dropPrompt } = await tx.competition.findUniqueOrThrow({
    where: { id: competitionId },
    select: { dropPrompt: true },
  });
  return dropPrompt;
}
