// Đọc đăng ký của một phiên từ CSDL thành đầu vào của `matchDropSession` (T-068). Hàm thuần ở
// @ud-nexus/core tự loại đăng ký không đủ điều kiện (mục 1.1), nên ở đây chỉ chép đúng dữ liệu.
import {
  DROP_AXES,
  activeChatHistoryConsentFilter,
  isDropAccountActive,
  type DropAxis,
  type DropFilterStatus,
  type DropRegistration,
  type DropTeamMember,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

type Tx = Prisma.TransactionClient;

/**
 * QT1, QT11, QT12: chỉ đưa vào phòng người đang ACTIVE (hạn chế ẩn danh đã qua hạn cũng tính, xem
 * `isDropAccountActive`) và còn chấp thuận lưu lịch sử trò chuyện ở phiên bản điều khoản hiện hành, cùng
 * cách lọc với API-46/API-47.
 */
const CHAT_CONSENT = {
  where: activeChatHistoryConsentFilter(),
  select: { id: true },
  take: 1,
} as const;

const ELIGIBILITY_SELECT = {
  accountStatus: true,
  anonRestrictedUntil: true,
  anonymizedAt: true,
  consentRecords: CHAT_CONSENT,
} as const;

const REGISTRATION_SELECT = {
  id: true,
  userId: true,
  kind: true,
  universityId: true,
  primaryAxis: true,
  secondaryAxis: true,
  filterStatus: true,
  confirmedAt: true,
  hasPriority: true,
  createdAt: true,
  user: { select: ELIGIBILITY_SELECT },
  team: {
    select: {
      id: true,
      status: true,
      competition: { select: { maxTeamSize: true } },
      members: {
        where: { leftAt: null },
        select: {
          userId: true,
          universityId: true,
          role: true,
          user: { select: ELIGIBILITY_SELECT },
        },
        orderBy: { joinedAt: "asc" },
      },
    },
  },
} as const satisfies Prisma.DropRegistrationSelect;

export type LoadedRegistration = Prisma.DropRegistrationGetPayload<{
  select: typeof REGISTRATION_SELECT;
}>;

interface Eligibility {
  readonly accountStatus: string;
  readonly anonRestrictedUntil: Date | null;
  readonly anonymizedAt: Date | null;
  readonly consentRecords: readonly unknown[];
}

/**
 * Web và Realtime không cần kiểm `anonymized_at` vì phiên của tài khoản đã ẩn danh hóa bị từ chối ngay ở
 * bước tra phiên (`requireSession`, `identityOf`); Worker đọc thẳng bản đăng ký, không qua phiên nào,
 * nên tự loại tài khoản đó.
 */
function isEligible(user: Eligibility, at: Date): boolean {
  return (
    isDropAccountActive(user, at) && user.anonymizedAt === null && user.consentRecords.length > 0
  );
}

function toAxis(value: string): DropAxis {
  if (!(DROP_AXES as readonly string[]).includes(value)) {
    // CHECK trong CSDL đã chặn; tới đây là dữ liệu hỏng nên dừng job thay vì ghép sai.
    throw new Error(`drop_registrations có mảng lạ: ${value}`);
  }
  return value as DropAxis;
}

export async function loadRegistrations(tx: Tx, sessionId: string): Promise<LoadedRegistration[]> {
  return tx.dropRegistration.findMany({
    where: { sessionId },
    select: REGISTRATION_SELECT,
    orderBy: { id: "asc" },
  });
}

/** `at`: giờ chạy ghép, mốc xét hạn chế ẩn danh đã hết hạn hay chưa. */
export function toMatchingRegistration(row: LoadedRegistration, at: Date): DropRegistration {
  const base = {
    id: row.id,
    userId: row.userId,
    universityId: row.universityId,
    primaryAxis: toAxis(row.primaryAxis),
    secondaryAxis: row.secondaryAxis === null ? null : toAxis(row.secondaryAxis),
    filterStatus: row.filterStatus as DropFilterStatus,
    confirmedAt: row.confirmedAt,
    hasPriority: row.hasPriority,
    createdAt: row.createdAt,
    userEligible: isEligible(row.user, at),
  };
  if (row.kind !== "TEAM") return { ...base, kind: "INDIVIDUAL" };
  if (row.team === null) throw new Error(`Đăng ký đội ${row.id} không có team_id`);

  const members: DropTeamMember[] = row.team.members.map((member) => ({
    userId: member.userId,
    universityId: member.universityId,
    eligible: isEligible(member.user, at),
  }));
  const leader = row.team.members.find((member) => member.role === "LEADER");
  return {
    ...base,
    kind: "TEAM",
    team: {
      id: row.team.id,
      recruiting: row.team.status === "RECRUITING",
      maxTeamSize: row.team.competition.maxTeamSize,
      // Đội không còn Trưởng nhóm thì không ai khớp, matchDropSession loại với NOT_TEAM_LEADER.
      leaderUserId: leader?.userId ?? "",
      members,
    },
  };
}
