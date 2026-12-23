// Kiểm tra người đăng ký, phiên và đội cho API-46 → API-49 (QT1, QT3, QT4, QT12, T-067).
import {
  ApiError,
  STUDENT_SYSTEM_ROLE,
  activeChatHistoryConsentFilter,
  dropAccountBlock,
  dropRegistrationWindow,
  isStudentVerificationRejected,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

import type { ActiveSession } from "@/lib/auth/session";
import { lockTeamForUpdate } from "@/lib/locks/team";
import { requireTeamIdentity } from "@/lib/teams/team-identity";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Người gọi được tham gia Phiên ghép đội: sinh viên (FORBIDDEN), không đang bị hạn chế ẩn danh
 * (ANON_RESTRICTED, QT1), đã có trường (STUDENT_IDENTITY_REQUIRED, drop_registrations.university_id
 * bắt buộc) và đã chấp thuận CHAT_HISTORY theo phiên bản chính sách hiện hành, chưa rút
 * (CONSENT_REQUIRED, QT12, `activeChatHistoryConsentFilter`). Chấp thuận bản cũ không được kế thừa.
 * Trả university_id để ghi vào bản đăng ký.
 */
export async function assertDropParticipant(
  db: Db,
  session: ActiveSession,
  now: Date,
): Promise<string> {
  const { user } = session;
  if (user.systemRole !== STUDENT_SYSTEM_ROLE) throw new ApiError("FORBIDDEN");
  // Cùng tiêu chí và mã lỗi với Realtime (WS-04), cùng tiêu chí với Worker ghép phòng (T-068):
  // hạn chế đã qua hạn coi như ACTIVE.
  const block = dropAccountBlock(user, now);
  if (block !== null) throw new ApiError(block);
  // Phiên có thể kết thúc bằng một đội mới, nên người bị từ chối xác minh dừng ngay từ bước đăng ký.
  if (isStudentVerificationRejected(user)) requireTeamIdentity(user);
  if (user.universityId === null) throw new ApiError("STUDENT_IDENTITY_REQUIRED");

  const consent = await db.consentRecord.findFirst({
    where: { userId: user.id, ...activeChatHistoryConsentFilter() },
    select: { id: true },
  });
  if (consent === null) {
    throw new ApiError("CONSENT_REQUIRED", {
      message: "Cần đồng ý lưu lịch sử thảo luận (CHAT_HISTORY) trước khi tham gia Phiên ghép đội.",
      hint: "Mở màn hình chấp thuận và xác nhận mục đích CHAT_HISTORY.",
    });
  }
  return user.universityId;
}

export interface VisibleDropSession {
  readonly id: string;
  readonly competitionId: string;
  readonly startsAt: Date;
  readonly status: string;
  readonly promptSnapshot: string;
}

/**
 * Phiên thuộc cuộc thi đã PUBLISHED trở đi, hoặc phiên thử (`isTrial = true`) do BTC/Admin mở;
 * phiên chính thức (`isTrial = false`) của cuộc thi DRAFT trả 404 để giữ kín trước khi phát hành.
 */
export async function findVisibleSession(db: Db, sessionId: string): Promise<VisibleDropSession> {
  const session = await db.dropSession.findFirst({
    where: {
      id: sessionId,
      OR: [{ competition: { status: { not: "DRAFT" } } }, { isTrial: true }],
    },
    select: { id: true, competitionId: true, startsAt: true, status: true, promptSnapshot: true },
  });
  if (session === null) throw new ApiError("NOT_FOUND");
  return session;
}

/**
 * Như {@link findVisibleSession} nhưng khóa dòng `drop_sessions` tới hết transaction, để các lần ghi
 * bản đăng ký của cùng phiên chạy lần lượt. Cổng lọc đọc nhận định của người khác rồi mới ghi; không
 * khóa thì hai người gửi cùng một nhận định đồng thời đều không thấy bản kia và cùng được ACCEPTED.
 * Khóa cũng xếp hàng với lệnh Worker chuyển phiên sang MATCHING, nên không có bản ghi lọt vào sau khi
 * Worker đã đọc danh sách. `FOR NO KEY UPDATE` không chặn khóa khóa ngoại khi chèn drop_registrations.
 */
export async function lockVisibleSession(
  tx: Prisma.TransactionClient,
  sessionId: string,
): Promise<VisibleDropSession> {
  await tx.$queryRaw`SELECT id FROM drop_sessions WHERE id = ${sessionId}::uuid FOR NO KEY UPDATE`;
  return findVisibleSession(tx, sessionId);
}

/** Sau khi chờ đủ khóa phiên và đội, dùng cùng mốc giờ để xét hạn và ghi confirmed_at. */
export function assertOpen(session: VisibleDropSession, now: Date) {
  const window = dropRegistrationWindow(session, now);
  if (window === "CLOSED") throw new ApiError("DROP_REGISTRATION_CLOSED");
  return { window, now };
}

/**
 * Đội đăng ký hoặc xác nhận phòng Đội–ứng viên (QT3, QT4). Giữ khóa đội dùng chung
 * ({@link lockTeamForUpdate}, cùng khóa với tạo lại mã mời, gia nhập, rời đội) tới hết transaction,
 * nên các điều kiện dưới đây còn đúng tới lúc ghi bản đăng ký.
 * - Đội không tồn tại, thuộc cuộc thi khác hoặc người gọi không thuộc đội: 404 NOT_FOUND.
 * - Thành viên thường: 403 NOT_TEAM_LEADER.
 * - Đội không RECRUITING: 409 TEAM_NOT_RECRUITING; đã đủ max_team_size: 409 TEAM_FULL.
 */
export async function assertTeamCanRegister(
  tx: Prisma.TransactionClient,
  input: { readonly teamId: string; readonly userId: string; readonly competitionId: string },
): Promise<void> {
  await lockTeamForUpdate(tx, input.teamId);
  const team = await tx.team.findUnique({
    where: { id: input.teamId },
    select: {
      competitionId: true,
      status: true,
      competition: { select: { maxTeamSize: true } },
      members: { where: { leftAt: null }, select: { userId: true, role: true } },
    },
  });
  const me = team?.members.find((member) => member.userId === input.userId);
  if (team === null || team.competitionId !== input.competitionId || me === undefined) {
    throw new ApiError("NOT_FOUND");
  }
  if (me.role !== "LEADER") throw new ApiError("NOT_TEAM_LEADER");
  if (team.status !== "RECRUITING") throw new ApiError("TEAM_NOT_RECRUITING");
  if (team.members.length >= team.competition.maxTeamSize) throw new ApiError("TEAM_FULL");
}
