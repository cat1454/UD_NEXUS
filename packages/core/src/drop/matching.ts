// Thuật toán ghép phòng Phiên ghép đội (QT4, N02), hàm thuần chạy trên Worker khi phiên chuyển MATCHING.
// Hợp đồng: docs/design/06-phien-ghep-doi-test-cases.md mục 1.1–1.2, ca kiểm thử TC-03 → TC-10.
// Không dùng AI/LLM (ADR-05); cùng hạt giống và cùng tập đăng ký luôn cho cùng kết quả.

import { normalizeSeed, tieKey } from "./tie-key";

export const DROP_AXES = [
  "TECH_DATA",
  "BUSINESS_MODEL",
  "PEOPLE_EXPERIENCE",
  "OPERATIONS_POLICY",
] as const;
export type DropAxis = (typeof DROP_AXES)[number];

export type DropFilterStatus = "PENDING" | "ACCEPTED" | "REJECTED";

/** Thành viên hiện hữu của đội (kể cả Trưởng nhóm). */
export interface DropTeamMember {
  readonly userId: string;
  readonly universityId: string;
  /** `account_status = ACTIVE` và đã chấp thuận `CHAT_HISTORY` (QT12). */
  readonly eligible: boolean;
}

export interface DropTeamSnapshot {
  readonly id: string;
  /** `teams.status = RECRUITING`. */
  readonly recruiting: boolean;
  readonly maxTeamSize: number;
  readonly leaderUserId: string;
  readonly members: readonly DropTeamMember[];
}

interface DropRegistrationBase {
  readonly id: string;
  readonly userId: string;
  /**
   * `drop_registrations.university_id` (NOT NULL). Với đăng ký đội đây là trường của Trưởng nhóm lúc
   * đăng ký; ghép phòng không dùng giá trị này cho đội mà xét trường của từng `team.members`.
   */
  readonly universityId: string;
  /** Mảng mạnh (cá nhân) hoặc mảng đội cần tìm (đội). */
  readonly primaryAxis: DropAxis;
  readonly secondaryAxis: DropAxis | null;
  readonly filterStatus: DropFilterStatus;
  readonly confirmedAt: Date | null;
  readonly hasPriority: boolean;
  readonly createdAt: Date;
  /** Người đăng ký đang ACTIVE và đã chấp thuận `CHAT_HISTORY` (QT12). */
  readonly userEligible: boolean;
}

export interface DropIndividualRegistration extends DropRegistrationBase {
  readonly kind: "INDIVIDUAL";
}

export interface DropTeamRegistration extends DropRegistrationBase {
  readonly kind: "TEAM";
  readonly team: DropTeamSnapshot;
}

export type DropRegistration = DropIndividualRegistration | DropTeamRegistration;

/** Một dòng `alias_blocks` còn hiệu lực; xét cả hai chiều. */
export interface DropAliasBlock {
  readonly blockerId: string;
  readonly blockedUserId: string;
}

export interface DropMatchingInput {
  readonly registrations: readonly DropRegistration[];
  readonly aliasBlocks?: readonly DropAliasBlock[];
}

export type DropRoomKind = "ONE_ON_ONE" | "TEAM_CANDIDATE";
export type DropSide = "SOLO" | "TEAM" | "CANDIDATE";

export interface DropParticipantPlan {
  readonly userId: string;
  /** `null` với thành viên đội không phải người đăng ký. */
  readonly registrationId: string | null;
  readonly side: DropSide;
  readonly isDecider: boolean;
}

export interface DropRoomPlan {
  readonly kind: DropRoomKind;
  readonly teamId: string | null;
  readonly participants: readonly DropParticipantPlan[];
}

export type DropExclusionReason =
  | "FILTER_NOT_ACCEPTED"
  | "NOT_CONFIRMED"
  | "USER_INELIGIBLE"
  | "TEAM_NOT_RECRUITING"
  | "TEAM_FULL"
  | "NOT_TEAM_LEADER";

export interface DropExclusion {
  readonly registrationId: string;
  readonly reason: DropExclusionReason;
}

/** Lý do hoãn ghi vào `drop_sessions.postponed_reason` (mục 1.2 Pha 3, TC-07). */
export type DropPostponedReason = "NO_ROOM_MATCHED";

interface DropMatchOutcomeBase {
  readonly rooms: readonly DropRoomPlan[];
  /** Đăng ký hợp lệ nhưng chưa có phòng: Worker đặt `has_priority = true` cho đợt sau. */
  readonly unmatchedRegistrationIds: readonly string[];
  /** Đăng ký không đủ điều kiện vào hàng đợi (mục 1.1); không nhận cờ ưu tiên. */
  readonly excluded: readonly DropExclusion[];
}

/** `DISCUSSING` khi có ít nhất 1 phòng, ngược lại `POSTPONED` kèm lý do để Worker ghi thẳng vào CSDL. */
export type DropMatchResult =
  | (DropMatchOutcomeBase & { readonly status: "DISCUSSING"; readonly postponedReason: null })
  | (DropMatchOutcomeBase & {
      readonly status: "POSTPONED";
      readonly postponedReason: DropPostponedReason;
    });

/** Đầu vào vi phạm ràng buộc CSDL (trùng khóa, sai kind…): lỗi lập trình, không phải lỗi người dùng. */
export class DropMatchingInputError extends Error {
  override readonly name = "DropMatchingInputError";
}

interface Ranked<R extends DropRegistration> {
  readonly reg: R;
  readonly key: number;
}

/**
 * Ghép phòng cho một phiên: Pha 1 Đội–ứng viên, Pha 2 ghép 1-1, Pha 3 kết phiên (mục 1.2).
 * Mỗi `userId` xuất hiện tối đa ở một phòng. Kết quả không phụ thuộc thứ tự mảng đầu vào.
 */
export function matchDropSession(input: DropMatchingInput, seed: bigint | number): DropMatchResult {
  const normalizedSeed = normalizeSeed(seed);
  assertValidInput(input.registrations);

  const excluded: DropExclusion[] = [];
  const individuals: Ranked<DropIndividualRegistration>[] = [];
  const teams: Ranked<DropTeamRegistration>[] = [];
  for (const reg of input.registrations) {
    const reason = exclusionReason(reg);
    if (reason !== null) {
      excluded.push({ registrationId: reg.id, reason });
      continue;
    }
    const key = tieKey(normalizedSeed, reg.id);
    if (reg.kind === "TEAM") teams.push({ reg, key });
    else individuals.push({ reg, key });
  }
  individuals.sort(compareRanked);
  teams.sort(compareRanked);

  const blocked = blockPairs(input.aliasBlocks ?? []);
  const assigned = new Set<string>();
  const rooms: DropRoomPlan[] = [];

  for (const { reg: team } of teams) {
    const room = matchTeam(team, individuals, assigned, blocked);
    if (room === null) continue;
    rooms.push(room);
    for (const p of room.participants) assigned.add(p.userId);
  }
  rooms.push(...matchOneOnOne(individuals, assigned, blocked));

  const unmatchedRegistrationIds = [...teams, ...individuals]
    .filter(({ reg }) => !assigned.has(reg.userId))
    .map(({ reg }) => reg.id);
  excluded.sort((a, b) => compareStrings(a.registrationId, b.registrationId));

  const outcome = { rooms, unmatchedRegistrationIds, excluded };
  return rooms.length > 0
    ? { ...outcome, status: "DISCUSSING", postponedReason: null }
    : { ...outcome, status: "POSTPONED", postponedReason: "NO_ROOM_MATCHED" };
}

function exclusionReason(reg: DropRegistration): DropExclusionReason | null {
  if (reg.filterStatus !== "ACCEPTED") return "FILTER_NOT_ACCEPTED";
  if (reg.confirmedAt === null) return "NOT_CONFIRMED";
  if (!reg.userEligible) return "USER_INELIGIBLE";
  if (reg.kind === "INDIVIDUAL") return null;

  const { team } = reg;
  if (!team.recruiting) return "TEAM_NOT_RECRUITING";
  if (team.members.length >= team.maxTeamSize) return "TEAM_FULL";
  const registrantIsMember = team.members.some((m) => m.userId === reg.userId);
  if (team.leaderUserId !== reg.userId || !registrantIsMember) return "NOT_TEAM_LEADER";
  return null;
}

/** Thứ tự (has_priority DESC, created_at ASC, tieKey ASC), cuối cùng id ASC để luôn toàn phần. */
function compareRanked(a: Ranked<DropRegistration>, b: Ranked<DropRegistration>): number {
  if (a.reg.hasPriority !== b.reg.hasPriority) return a.reg.hasPriority ? -1 : 1;
  const byTime = a.reg.createdAt.getTime() - b.reg.createdAt.getTime();
  if (byTime !== 0) return byTime;
  if (a.key !== b.key) return a.key - b.key;
  return compareStrings(a.reg.id, b.reg.id);
}

function compareStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function pairKey(a: string, b: string): string {
  return `${a}\u0000${b}`;
}

function blockPairs(blocks: readonly DropAliasBlock[]): ReadonlySet<string> {
  const pairs = new Set<string>();
  for (const { blockerId, blockedUserId } of blocks) {
    pairs.add(pairKey(blockerId, blockedUserId));
    pairs.add(pairKey(blockedUserId, blockerId));
  }
  return pairs;
}

/** Bậc khớp ứng viên với đội (1 tốt nhất), `null` nếu không thuộc bậc nào (mục 1.2 Pha 1). */
function candidateTier(
  cand: DropIndividualRegistration,
  team: DropTeamRegistration,
  teamUniversities: ReadonlySet<string>,
): number | null {
  const otherSchool = !teamUniversities.has(cand.universityId);
  if (cand.primaryAxis === team.primaryAxis) return otherSchool ? 1 : 2;
  if (!otherSchool) return null;
  if (cand.secondaryAxis === team.primaryAxis) return 3;
  if (team.secondaryAxis !== null && cand.primaryAxis === team.secondaryAxis) return 4;
  return null;
}

function matchTeam(
  team: DropTeamRegistration,
  individuals: readonly Ranked<DropIndividualRegistration>[],
  assigned: ReadonlySet<string>,
  blocked: ReadonlySet<string>,
): DropRoomPlan | null {
  if (assigned.has(team.userId)) return null;
  const members = [...team.team.members].sort((a, b) => compareStrings(a.userId, b.userId));
  const memberIds = new Set(members.map((m) => m.userId));
  const universities = new Set(members.map((m) => m.universityId));

  let best: { reg: DropIndividualRegistration; tier: number } | null = null;
  for (const { reg: cand } of individuals) {
    if (assigned.has(cand.userId) || memberIds.has(cand.userId)) continue;
    if (members.some((m) => blocked.has(pairKey(cand.userId, m.userId)))) continue;
    const tier = candidateTier(cand, team, universities);
    // Mảng đã sắp xếp: ứng viên đến trước thắng khi cùng bậc.
    if (tier !== null && (best === null || tier < best.tier)) best = { reg: cand, tier };
    if (best?.tier === 1) break;
  }
  if (best === null) return null;

  const otherMembers = members
    .filter((m) => m.userId !== team.userId && m.eligible && !assigned.has(m.userId))
    .map((m) => ({
      userId: m.userId,
      registrationId: null,
      side: "TEAM" as const,
      isDecider: false,
    }));
  return {
    kind: "TEAM_CANDIDATE",
    teamId: team.team.id,
    participants: [
      { userId: team.userId, registrationId: team.id, side: "TEAM", isDecider: true },
      ...otherMembers,
      { userId: best.reg.userId, registrationId: best.reg.id, side: "CANDIDATE", isDecider: true },
    ],
  };
}

/** Bậc đối tác 1-1 (1 tốt nhất): khác trường trước, rồi khác mảng (mục 1.2 Pha 2). */
function partnerTier(a: DropIndividualRegistration, b: DropIndividualRegistration): number {
  const sameSchool = a.universityId === b.universityId;
  const sameAxis = a.primaryAxis === b.primaryAxis;
  return (sameSchool ? 2 : 0) + (sameAxis ? 1 : 0) + 1;
}

function matchOneOnOne(
  individuals: readonly Ranked<DropIndividualRegistration>[],
  assigned: Set<string>,
  blocked: ReadonlySet<string>,
): DropRoomPlan[] {
  const rooms: DropRoomPlan[] = [];
  for (let i = 0; i < individuals.length; i++) {
    const a = individuals[i]?.reg;
    if (a === undefined || assigned.has(a.userId)) continue;

    let best: { reg: DropIndividualRegistration; tier: number } | null = null;
    for (let j = i + 1; j < individuals.length; j++) {
      const b = individuals[j]?.reg;
      if (b === undefined || assigned.has(b.userId)) continue;
      if (blocked.has(pairKey(a.userId, b.userId))) continue;
      const tier = partnerTier(a, b);
      if (best === null || tier < best.tier) best = { reg: b, tier };
      if (best.tier === 1) break;
    }
    if (best === null) continue;

    assigned.add(a.userId);
    assigned.add(best.reg.userId);
    rooms.push({
      kind: "ONE_ON_ONE",
      teamId: null,
      participants: [a, best.reg].map((r) => ({
        userId: r.userId,
        registrationId: r.id,
        side: "SOLO" as const,
        isDecider: true,
      })),
    });
  }
  return rooms;
}

function assertValidInput(registrations: readonly DropRegistration[]): void {
  const ids = new Set<string>();
  const users = new Set<string>();
  const teamIds = new Set<string>();
  /** userId → đội chứa người đó; QT3: mỗi người chỉ thuộc một đội trong cuộc thi. */
  const memberTeam = new Map<string, string>();
  for (const reg of registrations) {
    if (ids.has(reg.id)) fail(`trùng registration.id ${reg.id}`);
    if (users.has(reg.userId)) fail(`trùng user_id ${reg.userId} trong cùng phiên`);
    ids.add(reg.id);
    users.add(reg.userId);
    if (reg.secondaryAxis === reg.primaryAxis)
      fail(`secondary_axis trùng primary_axis ở ${reg.id}`);
    if (Number.isNaN(reg.createdAt.getTime())) fail(`created_at không hợp lệ ở ${reg.id}`);
    if (reg.kind === "TEAM") {
      if (teamIds.has(reg.team.id)) fail(`đội ${reg.team.id} đăng ký hai lần trong phiên`);
      teamIds.add(reg.team.id);
      const memberIds = new Set(reg.team.members.map((m) => m.userId));
      if (memberIds.size !== reg.team.members.length)
        fail(`đội ${reg.team.id} có thành viên trùng`);
      for (const userId of memberIds) {
        const other = memberTeam.get(userId);
        if (other !== undefined) fail(`user_id ${userId} thuộc cả đội ${other} và ${reg.team.id}`);
        memberTeam.set(userId, reg.team.id);
      }
    }
  }
}

function fail(message: string): never {
  throw new DropMatchingInputError(message);
}
