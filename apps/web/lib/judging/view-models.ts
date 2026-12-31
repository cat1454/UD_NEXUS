// Logic thuần cho SC-28 (Hội đồng chấm) và SC-41 (Nhận lời mời) — T-183.
// Không phụ thuộc React hay Next.js để kiểm thử đơn vị nhanh và rõ ràng.
import type {
  MatrixTeam,
  ClientApiError,
  CompetitionJudgeItem,
  FacultyReviewStatus,
  InvitationKind,
  JudgeAssignmentStatus,
  JudgeInvitationStatus,
  OrganizerCompetitionRound,
  PaginationMeta,
  RoundJudgeAssignmentRow,
  ScoreStatus,
} from "./api-client";

export const MAX_JUDGE_INVITE_EMAILS = 50;
export const MAX_EMAIL_LENGTH = 255;
export const MIN_JUDGES_PER_SUBMISSION = 2;
export const MAX_REVOKE_REASON_LENGTH = 500;
export const MAX_ASSIGNMENT_REASON_LENGTH = 1000;
export const MAX_MANUAL_JUDGES_PER_BATCH = 5;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ParsedJudgeEmails {
  readonly emails: readonly string[];
  readonly invalidEmails: readonly string[];
  readonly duplicateCount: number;
  readonly error: string | null;
}

/** Chuẩn hóa danh sách email mời giám khảo theo hợp đồng API-96. */
export function parseAndValidateJudgeEmails(raw: string): ParsedJudgeEmails {
  const tokens = raw
    .split(/[\s,;]+/)
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.length > 0);

  const seen = new Set<string>();
  const emails: string[] = [];
  const invalidEmails: string[] = [];
  let duplicateCount = 0;

  for (const token of tokens) {
    if (seen.has(token)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(token);
    if (token.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(token)) {
      invalidEmails.push(token);
    } else {
      emails.push(token);
    }
  }

  let error: string | null = null;
  if (invalidEmails.length > 0) {
    error = `Có ${invalidEmails.length} địa chỉ email không hợp lệ: ${invalidEmails.slice(0, 3).join(", ")}${invalidEmails.length > 3 ? "…" : ""}.`;
  } else if (emails.length === 0) {
    error = "Nhập ít nhất 1 địa chỉ email để gửi lời mời.";
  } else if (emails.length > MAX_JUDGE_INVITE_EMAILS) {
    error = `Mỗi lần chỉ gửi tối đa ${MAX_JUDGE_INVITE_EMAILS} địa chỉ email (hiện có ${emails.length}).`;
  }

  return { emails, invalidEmails, duplicateCount, error };
}

export interface SubmissionAssignmentGroup {
  readonly submissionId: string;
  readonly teamName: string;
  readonly activeByJudgeId: ReadonlyMap<string, RoundJudgeAssignmentRow>;
  readonly replacedRows: readonly RoundJudgeAssignmentRow[];
  readonly activeJudgeCount: number;
  readonly allRows: readonly RoundJudgeAssignmentRow[];
}

/** Nhóm các dòng API-165 theo bài dự thi; không tính REPLACED vào tổng số giám khảo phụ trách. */
export function groupAssignmentsBySubmission(
  rows: readonly RoundJudgeAssignmentRow[],
  teams?: readonly MatrixTeam[],
): readonly SubmissionAssignmentGroup[] {
  const map = new Map<
    string,
    {
      submissionId: string;
      teamName: string;
      activeByJudgeId: Map<string, RoundJudgeAssignmentRow>;
      replacedRows: RoundJudgeAssignmentRow[];
      allRows: RoundJudgeAssignmentRow[];
    }
  >();

  for (const row of rows) {
    let group = map.get(row.submissionId);
    if (!group) {
      group = {
        submissionId: row.submissionId,
        teamName: row.teamName,
        activeByJudgeId: new Map(),
        replacedRows: [],
        allRows: [],
      };
      map.set(row.submissionId, group);
    }
    group.allRows.push(row);
    if (row.status === "REPLACED") {
      group.replacedRows.push(row);
    } else {
      group.activeByJudgeId.set(row.judgeId, row);
    }
  }

  const eligibility = new Map(teams?.map((t) => [t.submissionId, t.judging.eligibility]));
  for (const team of teams ?? []) {
    if (team.submissionId && !map.has(team.submissionId))
      map.set(team.submissionId, {
        submissionId: team.submissionId,
        teamName: team.name,
        activeByJudgeId: new Map(),
        replacedRows: [],
        allRows: [],
      });
  }
  return [...map.values()].map((group) => ({
    ...group,
    activeJudgeCount:
      teams === undefined
        ? group.activeByJudgeId.size
        : [...group.activeByJudgeId.keys()].filter(
            (id) => eligibility.get(group.submissionId)?.[id] === "ELIGIBLE",
          ).length,
  }));
}

/** Chỉ kết luận đủ/thiếu giám khảo cho toàn vòng khi không lọc trạng thái và dữ liệu nằm gọn trong 1 trang. */
export function isRoundCoverageComplete(
  meta: PaginationMeta,
  statusFilter: JudgeAssignmentStatus | "",
): boolean {
  return statusFilter === "" && meta.totalPages <= 1;
}

export function isSubmissionUnderAssigned(
  group: SubmissionAssignmentGroup,
  coverageComplete: boolean,
): boolean {
  return coverageComplete && group.activeJudgeCount < MIN_JUDGES_PER_SUBMISSION;
}

export function isAssignmentOverdue(
  assignment: Pick<RoundJudgeAssignmentRow, "status" | "dueAt">,
  serverNowMs: number,
): boolean {
  if (assignment.status !== "ASSIGNED" && assignment.status !== "IN_PROGRESS") {
    return false;
  }
  if (assignment.dueAt === null) return false;
  const dueMs = Date.parse(assignment.dueAt);
  return Number.isFinite(dueMs) && dueMs < serverNowMs;
}

/** Bảng điểm chưa khóa thì thay được, kể cả trước hạn khi giám khảo báo bận (API-99). */
export function canReplaceAssignment(assignment: Pick<RoundJudgeAssignmentRow, "status">): boolean {
  return assignment.status === "ASSIGNED" || assignment.status === "IN_PROGRESS";
}

/** API thay giám khảo không chặn khi quá hạn chấm, vì đó là lúc cần thay người chưa chấm. */
export function isRoundReplaceable(
  round: Pick<OrganizerCompetitionRound, "status"> | null,
): boolean {
  return round !== null && (round.status === "CLOSED" || round.status === "JUDGING");
}

export function canUnlockScore(
  assignment: Pick<RoundJudgeAssignmentRow, "status" | "scoreId" | "scoreStatus">,
): boolean {
  return (
    assignment.status === "LOCKED" &&
    assignment.scoreId !== null &&
    assignment.scoreStatus === "LOCKED"
  );
}

export function isRoundAssignable(
  round: Pick<OrganizerCompetitionRound, "status" | "judgingDeadlineAt"> | null,
  serverNowMs: number,
): boolean {
  if (!round) return false;
  if (round.status !== "CLOSED" && round.status !== "JUDGING") return false;
  if (round.judgingDeadlineAt === null) return true;
  const deadlineMs = Date.parse(round.judgingDeadlineAt);
  return Number.isFinite(deadlineMs) && deadlineMs > serverNowMs;
}

/** Số giám khảo hợp lệ của một bài: đang phụ trách hoặc còn đủ điều kiện để phân công thêm. */
export function countAvailableJudges(
  eligibility: Readonly<Record<string, string>>,
  activeJudgeIds: ReadonlySet<string>,
): number {
  const eligible = Object.keys(eligibility).filter((id) => eligibility[id] === "ELIGIBLE");
  return new Set([...activeJudgeIds, ...eligible]).size;
}

export function getRoundNotAssignableReason(
  round: Pick<OrganizerCompetitionRound, "status" | "judgingDeadlineAt"> | null,
  serverNowMs: number,
): string | null {
  if (!round) return "Chọn một vòng thi để thao tác phân công.";
  if (round.status !== "CLOSED" && round.status !== "JUDGING") {
    return round.status === "DONE"
      ? "Vòng đã hoàn tất, ma trận chỉ để xem lại."
      : "Chỉ phân công được khi vòng thi ở trạng thái Đã đóng hoặc Đang chấm.";
  }
  if (round.judgingDeadlineAt !== null) {
    const deadlineMs = Date.parse(round.judgingDeadlineAt);
    if (Number.isFinite(deadlineMs) && deadlineMs <= serverNowMs) {
      return "Vòng thi đã quá hạn chấm nên không nhận phân công mới.";
    }
  }
  return null;
}

export function summarizeFacultyReviews(judge: CompetitionJudgeItem): {
  readonly pending: number;
  readonly cleared: number;
  readonly conflict: number;
} {
  let pending = 0;
  let cleared = 0;
  let conflict = 0;
  for (const review of judge.facultyReviews) {
    if (review.status === "PENDING_REVIEW") pending += 1;
    else if (review.status === "CLEARED") cleared += 1;
    else if (review.status === "CONFLICT") conflict += 1;
  }
  return { pending, cleared, conflict };
}

export function describeJudgeInvitationStatus(status: JudgeInvitationStatus): {
  readonly badgeStatus: string;
  readonly label: string;
} {
  switch (status) {
    case "PENDING":
      return { badgeStatus: "PENDING", label: "Đang chờ nhận lời" };
    case "ACCEPTED":
      return { badgeStatus: "ACCEPTED", label: "Đã chấp nhận" };
    case "EXPIRED":
      return { badgeStatus: "EXPIRED", label: "Đã hết hạn" };
    case "REVOKED":
      return { badgeStatus: "REVOKED", label: "Đã thu hồi" };
  }
}

export function describeCoiDeclaration(judge: CompetitionJudgeItem): {
  readonly badgeStatus: string;
  readonly label: string;
  readonly detail: string;
} {
  if (judge.invitationStatus !== "ACCEPTED") {
    return {
      badgeStatus: "CLOSED",
      label: "Chưa nhận lời mời",
      detail: "Giám khảo chỉ khai báo xung đột lợi ích sau khi chấp nhận lời mời.",
    };
  }
  if (!judge.coiDeclared) {
    return {
      badgeStatus: "PENDING",
      label: "Chưa khai báo",
      detail: "Cần khai báo xung đột lợi ích trước khi phân công chấm.",
    };
  }
  const hasDirectTeamConflict = judge.conflictTeamIds.length > 0;
  const hasFacultyDeclaration = judge.conflictFaculties.length > 0;
  if (hasDirectTeamConflict || hasFacultyDeclaration) {
    const parts: string[] = [];
    if (hasDirectTeamConflict) {
      parts.push(`${judge.conflictTeamIds.length} đội trực tiếp`);
    }
    if (hasFacultyDeclaration) {
      parts.push(`${judge.conflictFaculties.length} khoa cần rà soát`);
    }
    return {
      badgeStatus: "LINK_FIX_REQUIRED",
      label: "Đã khai báo — có lưu ý xung đột",
      detail: parts.join(", "),
    };
  }
  return {
    badgeStatus: "ELIGIBLE",
    label: "Đã khai báo — không xung đột",
    detail: "Không ghi nhận xung đột trực tiếp hoặc theo khoa.",
  };
}

export function describeFacultyReviewStatus(status: FacultyReviewStatus): {
  readonly badgeStatus: string;
  readonly label: string;
} {
  switch (status) {
    case "PENDING_REVIEW":
      return { badgeStatus: "PENDING", label: "Chờ rà soát" };
    case "CLEARED":
      return { badgeStatus: "ELIGIBLE", label: "Không trùng khoa" };
    case "CONFLICT":
      return { badgeStatus: "REJECTED", label: "Có xung đột" };
  }
}

export function describeAssignmentStatus(status: JudgeAssignmentStatus): {
  readonly badgeStatus: string;
  readonly label: string;
} {
  switch (status) {
    case "ASSIGNED":
      return { badgeStatus: "OPEN", label: "Đã phân công" };
    case "IN_PROGRESS":
      return { badgeStatus: "UNDER_REVIEW", label: "Đang chấm" };
    case "LOCKED":
      return { badgeStatus: "LOCKED", label: "Đã khóa điểm" };
    case "REPLACED":
      return { badgeStatus: "WITHDRAWN", label: "Đã thay thế" };
  }
}

export function describeScoreStatus(status: ScoreStatus | null): {
  readonly badgeStatus: string;
  readonly label: string;
} {
  switch (status) {
    case "DRAFT":
      return { badgeStatus: "DRAFT", label: "Bản nháp điểm" };
    case "UNLOCKED":
      return { badgeStatus: "PENDING", label: "Đã mở khóa" };
    case "LOCKED":
      return { badgeStatus: "LOCKED", label: "Đã khóa điểm" };
    default:
      return { badgeStatus: "CLOSED", label: "Chưa có điểm" };
  }
}

export function describeRoundStatus(status: string): string {
  switch (status) {
    case "UPCOMING":
      return "Sắp diễn ra";
    case "OPEN":
      return "Đang mở nộp bài";
    case "CLOSED":
      return "Đã đóng nộp bài";
    case "JUDGING":
      return "Đang chấm";
    case "DONE":
      return "Hoàn tất";
    default:
      return status;
  }
}

export function describeInvitationKind(kind: InvitationKind): {
  readonly label: string;
  readonly roleSummary: string;
} {
  switch (kind) {
    case "JUDGE":
      return {
        label: "Giám khảo",
        roleSummary: "Tham gia Hội đồng chấm điểm và khai báo xung đột lợi ích trước khi nhận bài.",
      };
    case "ORGANIZER_MEMBER":
      return {
        label: "Thành viên Ban tổ chức",
        roleSummary: "Tham gia quản lý cuộc thi cùng đơn vị tổ chức.",
      };
    case "COMPETITION_STAFF":
      return {
        label: "Ban tổ chức cuộc thi",
        roleSummary: "Tham gia quản lý một cuộc thi được giao.",
      };
    case "MENTOR":
      return {
        label: "Cố vấn chuyên môn",
        roleSummary: "Tham gia mở lịch cố vấn và góp ý cho các đội thi.",
      };
  }
}

export function postAcceptDestination(kind: InvitationKind): {
  readonly href: string;
  readonly label: string;
  readonly note: string;
} {
  switch (kind) {
    case "JUDGE":
      return {
        href: "/judge/conflicts",
        label: "Đi tới khai báo xung đột lợi ích",
        note: "Bạn cần khai báo xung đột lợi ích trước khi Ban tổ chức phân công bài chấm.",
      };
    case "ORGANIZER_MEMBER":
      return {
        href: "/organizer",
        label: "Vào không gian Ban tổ chức",
        note: "Bạn đã được thêm vào đơn vị tổ chức và có thể bắt đầu làm việc.",
      };
    case "COMPETITION_STAFF":
      return {
        href: "/organizer",
        label: "Vào không gian Ban tổ chức",
        note: "Bạn đã được thêm vào Ban tổ chức của cuộc thi và có thể bắt đầu làm việc.",
      };
    case "MENTOR":
      return {
        href: "/mentor/slots",
        label: "Quản lý lịch cố vấn",
        note: "Bạn có thể thiết lập khung giờ hỗ trợ cho các đội thi.",
      };
  }
}

export function formatJudgingDateTime(iso: string | null): string {
  if (!iso) return "Chưa đặt hạn";
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return "Không xác định";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(parsed));
}

export function getShortId(uuid: string): string {
  return uuid.slice(0, 8);
}

/** Chuyển lỗi API thành thông điệp tiếng Việt có hướng dẫn xử lý rõ ràng, không lộ mã kỹ thuật. */
export function describeJudgingMutationError(
  error: ClientApiError,
  context: "invite" | "revoke" | "assign" | "replace" | "unlock" | "accept",
): {
  readonly title: string;
  readonly message: string;
  readonly hint: string;
} {
  const detailsReason =
    typeof error.details?.reason === "string" ? error.details.reason : undefined;

  if (error.errorCode === "COI_CONFLICT") {
    return {
      title: "Phát hiện xung đột lợi ích",
      message: error.message || "Giám khảo có xung đột lợi ích hoặc từng cố vấn cho đội thi này.",
      hint: "Chọn giám khảo khác không có xung đột lợi ích với đội rồi thử lại.",
    };
  }

  if (error.errorCode === "CONFLICT" && detailsReason === "FACULTY_REVIEW_PENDING") {
    return {
      title: "Chưa hoàn tất rà soát theo khoa",
      message: "Giám khảo đang chờ Ban tổ chức xác nhận xung đột lợi ích theo khoa cho đội này.",
      hint: "Hoàn tất rà soát đầy đủ thành viên đội trước khi phân công hoặc thay thế.",
    };
  }

  if (error.errorCode === "MIN_JUDGES_REQUIRED") {
    return {
      title: "Chưa đủ số lượng giám khảo tối thiểu",
      message: "Mỗi bài dự thi cần ít nhất 2 giám khảo hợp lệ đang phụ trách.",
      hint: "Bổ sung thêm giám khảo đủ điều kiện rồi thực hiện lại thao tác.",
    };
  }

  if (error.errorCode === "RESULTS_ALREADY_PUBLISHED") {
    return {
      title: "Kết quả vòng thi đã công bố",
      message: "Không thể mở khóa bảng điểm sau khi kết quả của vòng thi này đã được công bố.",
      hint: "Kiểm tra lại trạng thái vòng thi hoặc liên hệ quản trị viên nếu cần đối soát.",
    };
  }

  if (error.errorCode === "INVITATION_INVALID") {
    return {
      title: "Lời mời không còn hiệu lực",
      message: "Đường dẫn lời mời không hợp lệ, đã được sử dụng, đã thu hồi hoặc đã hết hạn.",
      hint: "Liên hệ Ban tổ chức để yêu cầu gửi lại lời mời mới.",
    };
  }

  if (error.errorCode === "RATE_LIMITED") {
    const retryNote =
      error.retryAfterSeconds !== null
        ? `Vui lòng thử lại sau khoảng ${error.retryAfterSeconds} giây.`
        : "Vui lòng đợi ít phút rồi thử lại.";
    return {
      title: "Thao tác quá nhanh",
      message: "Hệ thống đang tạm giới hạn số yêu cầu liên tiếp.",
      hint: retryNote,
    };
  }

  if (error.errorCode === "CSRF_INVALID") {
    return {
      title: "Phiên bảo mật cần làm mới",
      message: "Mã xác thực thao tác không còn khớp với phiên hiện tại.",
      hint: "Tải lại trang rồi thử lại để hệ thống làm mới phiên.",
    };
  }

  if (error.errorCode === "UNAUTHENTICATED") {
    return {
      title: "Phiên đăng nhập đã hết hạn",
      message: "Bạn cần đăng nhập lại để tiếp tục thao tác.",
      hint: "Đăng nhập lại rồi thực hiện lại bước vừa rồi.",
    };
  }

  if (error.errorCode === "CONSENT_REQUIRED") {
    return {
      title: "Cần xác nhận chấp thuận xử lý dữ liệu",
      message: "Tài khoản cần hoàn tất bước chấp thuận chính sách dữ liệu trước khi nhận lời mời.",
      hint: "Chuyển tới trang đăng nhập để xác nhận chấp thuận rồi quay lại đường dẫn này.",
    };
  }

  if (error.errorCode === "CONFLICT") {
    if (context === "revoke") {
      return {
        title: "Không thể thu hồi hoặc rút giám khảo",
        message: "Giám khảo còn bài chưa khóa điểm hoặc lời mời đã thay đổi trạng thái.",
        hint: "Thay thế giám khảo ở các bài đang phân công hoặc đang chấm trước, sau đó tải lại danh sách.",
      };
    }
    if (context === "replace") {
      return {
        title: "Không thể thay thế giám khảo",
        message:
          "Bảng điểm đã khóa, phân công đã được thay, hoặc giám khảo thay thế không đủ điều kiện.",
        hint: "Tải lại ma trận phân công để xem trạng thái mới nhất.",
      };
    }
    if (context === "unlock") {
      return {
        title: "Không thể mở khóa bảng điểm",
        message: "Bảng điểm hiện không còn ở trạng thái đã khóa hoặc giám khảo không đủ điều kiện.",
        hint: "Tải lại ma trận phân công để xem trạng thái mới nhất.",
      };
    }
    if (context === "invite") {
      return {
        title: "Không thể gửi lời mời",
        message: "Một hoặc nhiều địa chỉ email đã có lời mời đang chờ gần đây.",
        hint: "Kiểm tra danh sách Hội đồng chấm hoặc loại bỏ email đã mời rồi thử lại.",
      };
    }
  }

  const titleByContext: Record<typeof context, string> = {
    invite: "Chưa gửi được lời mời",
    revoke: "Chưa thu hồi được lời mời",
    assign: "Chưa lưu được phân công",
    replace: "Chưa thay thế được giám khảo",
    unlock: "Chưa mở khóa được bảng điểm",
    accept: "Chưa chấp nhận được lời mời",
  };

  return {
    title: titleByContext[context],
    message: error.message || "Không thể hoàn tất yêu cầu.",
    hint: error.hint || "Vui lòng kiểm tra dữ liệu và thử lại.",
  };
}

/** Chỉ hiển thị các giám khảo ACCEPTED hợp lệ để chọn phân công hoặc thay thế. */
export function getAcceptedJudges(
  judges: readonly CompetitionJudgeItem[],
): readonly (CompetitionJudgeItem & { readonly judgeId: string })[] {
  return judges.filter(
    (judge): judge is CompetitionJudgeItem & { readonly judgeId: string } =>
      judge.invitationStatus === "ACCEPTED" && judge.judgeId !== null,
  );
}
