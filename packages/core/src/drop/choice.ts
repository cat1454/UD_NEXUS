// Lựa chọn cuối phiên và kết quả phòng (N04, QT3, QT5, QT11, T-098). Chỉ quy tắc thuần: REST (API-51,
// API-52), Socket.IO (WS-10, WS-11) và Worker dùng chung; việc khóa dòng và ghi CSDL ở packages/db.
import { z } from "zod";

import {
  checkTeamEligibility,
  type TeamEligibilityRules,
  type TeamEligibilityStatus,
} from "../team/eligibility";

import { dropRoomClock, dropRoomRefSchema, type DropRoomTiming } from "./room";

/** Thứ tự tăng dần: END (0) < SAVE_CONNECTION (1) < REVEAL (2); không chọn tính là END. */
export const DROP_CHOICES = ["END", "SAVE_CONNECTION", "REVEAL"] as const;
export type DropChoice = (typeof DROP_CHOICES)[number];

export const DROP_OUTCOMES = [
  "TEAM_FORMED",
  "CANDIDATE_JOINED",
  "CONNECTION_SAVED",
  "ENDED",
] as const;
export type DropOutcome = (typeof DROP_OUTCOMES)[number];

/** Chỉ hai kết quả này mới được trả danh tính (QT5). */
const REVEALING_OUTCOMES: readonly DropOutcome[] = ["TEAM_FORMED", "CANDIDATE_JOINED"];

/** Kênh Redis Pub/Sub (không phải phòng Socket.IO): Web và Worker báo phòng đã chốt kết quả. */
export const DROP_ROOM_OUTCOME_CHANNEL = "drop:room-outcome";

/** QT5, N04: kênh kết nối ẩn danh mở 7 ngày kể từ lúc chốt kết quả. */
export const SAVED_CONNECTION_TTL_DAYS = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function savedConnectionExpiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + SAVED_CONNECTION_TTL_DAYS * MS_PER_DAY);
}

export const dropChoiceSchema = z.enum(DROP_CHOICES);

/** Thân của API-51. */
export const dropChoiceBodySchema = z.strictObject({ choice: dropChoiceSchema });

/** Thân của `submit_choice` (WS-10). */
export const dropSubmitChoiceSchema = dropRoomRefSchema.extend({ choice: dropChoiceSchema });

export function dropChoiceRank(choice: DropChoice): number {
  return DROP_CHOICES.indexOf(choice);
}

/** Lựa chọn thấp hơn của hai bên; bên chưa chọn (`null`) tính là END. */
export function lowerDropChoice(a: DropChoice | null, b: DropChoice | null): DropChoice {
  const left = a ?? "END";
  const right = b ?? "END";
  return dropChoiceRank(left) <= dropChoiceRank(right) ? left : right;
}

export interface DropChoiceRoom extends DropRoomTiming {
  readonly outcome: string | null;
}

/**
 * Còn nhận lựa chọn: đúng giai đoạn CHOOSING theo giờ máy chủ và phòng chưa chốt kết quả. Đúng mốc
 * `choice_ends_at` là đã đóng; phòng kết thúc sớm hoặc đã đóng không nhận nữa.
 */
export function isDropChoiceWindowOpen(room: DropChoiceRoom, now: Date): boolean {
  return room.outcome === null && dropRoomClock(room, now).status === "CHOOSING";
}

/** Đến lúc chốt: kết thúc sớm, hoặc đã qua `choice_ends_at`. */
export function isDropRoomDue(room: DropChoiceRoom, now: Date): boolean {
  if (room.outcome !== null) return false;
  return room.status === "ENDED_EARLY" || now >= room.choiceEndsAt;
}

export interface DropOutcomeAccount {
  readonly userId: string;
  readonly accountStatus: string;
  readonly universityId: string | null;
  /** Đang là thành viên hoạt động của một đội trong cùng cuộc thi. */
  readonly hasActiveTeam: boolean;
}

export interface DropOutcomeTeamMember {
  readonly userId: string;
  readonly universityId: string;
  readonly role: string;
  readonly leftAt?: Date | null;
}

export interface DropOutcomeTeam {
  readonly status: string;
  readonly members: readonly DropOutcomeTeamMember[];
}

/** Dữ liệu đọc lại trong transaction, dưới khóa phòng, đội và người dùng, để kiểm điều kiện lập/gia nhập đội. */
export type DropOutcomeFacts =
  | {
      readonly kind: "ONE_ON_ONE";
      readonly competition: TeamEligibilityRules;
      /** Theo thứ tự cố định (người vào phòng trước đứng trước); người đầu tiên làm LEADER. */
      readonly accounts: readonly DropOutcomeAccount[];
    }
  | {
      readonly kind: "TEAM_CANDIDATE";
      readonly competition: TeamEligibilityRules;
      readonly team: DropOutcomeTeam | null;
      /** Người quyết định phía đội lúc ghép phòng. */
      readonly leaderUserId: string;
      readonly leader: DropOutcomeAccount;
      readonly candidate: DropOutcomeAccount;
    };

export interface DropOutcomeInput {
  /** Phòng đã kết thúc sớm (ENDED_EARLY): không có kết quả nào ngoài ENDED. */
  readonly isEndedEarly: boolean;
  /** Lựa chọn của hai người quyết định; `null` là chưa chọn. */
  readonly choices: readonly (DropChoice | null)[];
  /** Cần cho mọi kết quả mở kênh hoặc lập đội. Thiếu dữ liệu thì kết thúc phòng. */
  readonly facts: DropOutcomeFacts | null;
}

export const DROP_FALLBACK_REASONS = [
  "ACCOUNT_NOT_ACTIVE",
  "ALREADY_IN_TEAM",
  "UNIVERSITY_MISSING",
  "TEAM_WITHDRAWN",
  "TEAM_FULL",
  "LEADER_CHANGED",
  "FACTS_MISSING",
] as const;
export type DropFallbackReason = (typeof DROP_FALLBACK_REASONS)[number];

export interface DropOutcomeDecision {
  readonly outcome: DropOutcome;
  /** `teams.status` cho đội mới hoặc đội vừa thêm người (QT3); `null` với kết quả không đụng tới đội. */
  readonly teamStatus: TeamEligibilityStatus | null;
  /** Người làm LEADER khi lập đội mới (`TEAM_FORMED`). */
  readonly leaderUserId: string | null;
  /** Lý do hạ kết quả an toàn; rỗng khi không phải trường hợp hạ. Ghi log bất thường (QT5). */
  readonly reasons: readonly DropFallbackReason[];
}

const NO_TEAM = { teamStatus: null, leaderUserId: null } as const;

function ended(reasons: readonly DropFallbackReason[] = []): DropOutcomeDecision {
  return { outcome: "ENDED", ...NO_TEAM, reasons };
}

function saved(reasons: readonly DropFallbackReason[] = []): DropOutcomeDecision {
  return { outcome: "CONNECTION_SAVED", ...NO_TEAM, reasons };
}

/** Tài khoản không còn ACTIVE (bị đình chỉ, hạn chế ẩn danh) thì không mở kênh ẩn danh nữa. */
function degrade(
  reasons: readonly DropFallbackReason[],
  accounts: readonly DropOutcomeAccount[],
  isTeamWithdrawn: boolean,
): DropOutcomeDecision {
  const isBlocked = isTeamWithdrawn || accounts.some((a) => a.accountStatus !== "ACTIVE");
  return isBlocked ? ended(reasons) : saved(reasons);
}

function accountReasons(account: DropOutcomeAccount): DropFallbackReason[] {
  const reasons: DropFallbackReason[] = [];
  if (account.accountStatus !== "ACTIVE") reasons.push("ACCOUNT_NOT_ACTIVE");
  if (account.hasActiveTeam) reasons.push("ALREADY_IN_TEAM");
  if (account.universityId === null) reasons.push("UNIVERSITY_MISSING");
  return reasons;
}

function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

function decideFormTeam(
  facts: Extract<DropOutcomeFacts, { kind: "ONE_ON_ONE" }>,
): DropOutcomeDecision {
  const { accounts, competition } = facts;
  const reasons = accounts.flatMap(accountReasons);
  if (accounts.length !== 2) reasons.push("FACTS_MISSING");
  if (competition.maxTeamSize < accounts.length) reasons.push("TEAM_FULL");
  const universityIds = accounts.flatMap((a) => (a.universityId === null ? [] : [a.universityId]));
  const leader = accounts[0];
  if (reasons.length > 0 || leader === undefined) {
    return degrade(unique(reasons), accounts, false);
  }
  const eligibility = checkTeamEligibility(
    universityIds.map((universityId) => ({ universityId })),
    competition,
  );
  return {
    outcome: "TEAM_FORMED",
    teamStatus: eligibility.status,
    leaderUserId: leader.userId,
    reasons: [],
  };
}

function decideJoinTeam(
  facts: Extract<DropOutcomeFacts, { kind: "TEAM_CANDIDATE" }>,
): DropOutcomeDecision {
  const { team, competition, candidate, leader, leaderUserId } = facts;
  const accounts = [leader, candidate];
  const reasons: DropFallbackReason[] = [];
  if (team === null || team.status === "WITHDRAWN") {
    return degrade(["TEAM_WITHDRAWN"], accounts, true);
  }
  const active = team.members.filter(
    (member) => member.leftAt === undefined || member.leftAt === null,
  );
  if (leader.accountStatus !== "ACTIVE") reasons.push("ACCOUNT_NOT_ACTIVE");
  const currentLeader = active.find((member) => member.role === "LEADER");
  if (currentLeader?.userId !== leaderUserId) reasons.push("LEADER_CHANGED");
  if (!checkTeamEligibility(active, competition).hasOpenSlot) reasons.push("TEAM_FULL");
  reasons.push(...accountReasons(candidate));
  if (reasons.length > 0) return degrade(unique(reasons), accounts, false);
  if (candidate.universityId === null) return degrade(["UNIVERSITY_MISSING"], accounts, false);

  const eligibility = checkTeamEligibility(
    [...active, { universityId: candidate.universityId }],
    competition,
  );
  return {
    outcome: "CANDIDATE_JOINED",
    teamStatus: eligibility.status,
    leaderUserId: null,
    reasons: [],
  };
}

/**
 * Kết quả phòng = lựa chọn thấp hơn của hai người quyết định (QT5). REVEAL + REVEAL lập đội hoặc thêm
 * ứng viên nếu điều kiện còn đạt (QT3); không đạt thì hạ an toàn sang CONNECTION_SAVED (cả hai còn
 * ACTIVE) hoặc ENDED. Hàm không nhìn lựa chọn của từng bên riêng lẻ ngoài phép lấy min, nên đảo thứ tự
 * hai bên không đổi kết quả.
 */
export function decideDropOutcome(input: DropOutcomeInput): DropOutcomeDecision {
  if (input.isEndedEarly) return ended();
  const [first, second, ...extra] = input.choices;
  if (extra.length > 0) throw new RangeError("Phòng chỉ có hai người quyết định.");
  const lowest = lowerDropChoice(first ?? null, second ?? null);
  if (input.choices.length < 2 || lowest === "END") return ended();
  if (input.facts === null) return ended(["FACTS_MISSING"]);
  if (lowest === "SAVE_CONNECTION") {
    const accounts =
      input.facts.kind === "ONE_ON_ONE"
        ? input.facts.accounts
        : [input.facts.leader, input.facts.candidate];
    return accounts.length === 2 && accounts.every((a) => a.accountStatus === "ACTIVE")
      ? saved()
      : ended(["ACCOUNT_NOT_ACTIVE"]);
  }
  return input.facts.kind === "ONE_ON_ONE"
    ? decideFormTeam(input.facts)
    : decideJoinTeam(input.facts);
}

export interface DropRevealedMember {
  readonly userId: string;
  readonly fullName: string;
  readonly universityName: string;
}

export const dropRevealedMemberSchema = z.object({
  userId: z.uuid(),
  fullName: z.string(),
  universityName: z.string(),
});

/** Thân của API-52 và WS-11. `revealedMembers` chỉ có khi kết quả là TEAM_FORMED hoặc CANDIDATE_JOINED. */
export const dropRoomOutcomeSchema = z.object({
  outcome: z.enum(DROP_OUTCOMES),
  teamId: z.uuid().nullable(),
  revealedMembers: z.array(dropRevealedMemberSchema).optional(),
  savedConnectionId: z.uuid().nullable(),
  takeawayCardId: z.uuid().nullable(),
});
export type DropRoomOutcomePayload = z.output<typeof dropRoomOutcomeSchema>;

export function isRevealingOutcome(outcome: DropOutcome): boolean {
  return REVEALING_OUTCOMES.includes(outcome);
}

export interface DropRoomOutcomeView {
  readonly outcome: DropOutcome;
  readonly teamId: string | null;
  readonly savedConnectionId: string | null;
  readonly takeawayCardId: string | null;
  /** Thành viên đội kết quả trừ người xem; chỉ được dùng khi kết quả cho phép lộ danh tính. */
  readonly revealedMembers: readonly DropRevealedMember[];
}

/**
 * Dựng thân trả về theo QT5. Danh tính chỉ đi qua khi outcome là TEAM_FORMED hoặc CANDIDATE_JOINED và
 * đã có đội; mọi trường khác bị bỏ, kể cả khi nơi gọi truyền thừa. Bí danh, email, MSSV không bao giờ có ở đây.
 */
export function buildDropRoomOutcome(view: DropRoomOutcomeView): DropRoomOutcomePayload {
  const isRevealed = isRevealingOutcome(view.outcome) && view.teamId !== null;
  return {
    outcome: view.outcome,
    teamId: isRevealed ? view.teamId : null,
    ...(isRevealed
      ? {
          revealedMembers: view.revealedMembers.map(({ userId, fullName, universityName }) => ({
            userId,
            fullName,
            universityName,
          })),
        }
      : {}),
    savedConnectionId: view.outcome === "CONNECTION_SAVED" ? view.savedConnectionId : null,
    takeawayCardId: view.takeawayCardId,
  };
}

const roomOutcomeMessageSchema = z.object({
  roomId: z.uuid().transform((value) => value.toLowerCase()),
});

/** Thân tin của {@link DROP_ROOM_OUTCOME_CHANNEL}; chỉ có mã phòng, Realtime tự dựng nội dung cho từng người. */
export function dropRoomOutcomeMessage(roomId: string): string {
  return JSON.stringify({ roomId });
}

export function parseDropRoomOutcomeMessage(raw: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = roomOutcomeMessageSchema.safeParse(parsed);
  return result.success ? result.data.roomId : null;
}
