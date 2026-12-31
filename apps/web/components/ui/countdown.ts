// Hàm thuần tính thời gian còn lại theo `serverTime`, định dạng ô số hiển thị và mốc đọc cho trình đọc màn hình
// (design-system.md §6, §10; 05-thiet-ke-ui.md §5.1).

export type CountdownMode = "deadline" | "session";
export type CountdownTone = "normal" | "warning" | "critical" | "expired";
export type TimeInput = string | number | Date;

/** Hạn đăng ký / nộp bài cuộc thi: dưới 72 giờ chuyển trạng thái cảnh báo vàng cam (design-system.md §6). */
export const DEADLINE_WARNING_SECONDS = 72 * 3600;
/** Phiên ghép đội / lựa chọn cuối phiên / OTP: 60 giây cuối chuyển trạng thái khẩn cấp nền đỏ + vòng tiến độ co dần. */
export const SESSION_WARNING_SECONDS = 60;

export interface CountdownSegment {
  readonly value: string;
  readonly unit: "ngày" | "giờ" | "phút" | "giây";
}

export interface CountdownOptions {
  readonly mode?: CountdownMode;
  readonly warningThresholdSeconds?: number;
  readonly criticalThresholdSeconds?: number;
  /** Nhãn ngữ cảnh để trình đọc màn hình đọc trọn câu (ví dụ "Hạn đăng ký", "Phiên thảo luận"). */
  readonly label?: string;
  readonly expiredLabel?: string;
}

export interface CountdownSnapshot {
  readonly remainingSeconds: number;
  readonly tone: CountdownTone;
  /** Nhãn huy hiệu trạng thái ở góc phải thẻ (ví dụ "Còn hạn", "Dưới 72 giờ", "60 giây cuối", "Đã hết hạn"). */
  readonly statusLabel: string;
  /** Các ô số lớn kèm đơn vị bên dưới (ngày / giờ / phút / giây). */
  readonly segments: readonly CountdownSegment[];
  /** Trần giây của giai đoạn khẩn cấp để tính tỷ lệ co dần của vòng tiến độ tròn (mặc định 60 giây). */
  readonly criticalMaxSeconds: number;
  /** Văn bản hiển thị dạng gọn (ví dụ "Còn 11 ngày", "Còn 2 ngày 5 giờ" hoặc "Còn 05:12"). */
  readonly visualText: string;
  /** Câu tiếng Việt đầy đủ đơn vị cho trình đọc màn hình khi điều hướng tới phần tử `role="timer"`. */
  readonly spokenText: string;
  /** Khóa mốc thông báo; chỉ khi khóa này đổi thì vùng `aria-live="polite"` mới cập nhật văn bản. */
  readonly milestoneKey: string;
  /** Câu thông báo tại mốc hiện tại (mỗi giờ / mỗi phút / 30 giây cuối / 10 giây cuối / hết giờ). */
  readonly milestoneAnnouncement: string;
}

export function parseTimeMs(input: TimeInput): number {
  const ms =
    input instanceof Date ? input.getTime() : typeof input === "number" ? input : Date.parse(input);
  if (!Number.isFinite(ms)) {
    throw new Error(`CountdownTimer: mốc thời gian không hợp lệ (${String(input)}).`);
  }
  return ms;
}

/** Độ lệch giữa đồng hồ máy chủ và đồng hồ máy khách tại thời điểm nhận `serverTime`. */
export function computeServerOffsetMs(serverTime: TimeInput, clientNowMs: number): number {
  return parseTimeMs(serverTime) - clientNowMs;
}

/** Số giây còn lại tính theo giờ máy chủ đã bù độ lệch; làm tròn lên tới giây nguyên gần nhất và không âm. */
export function computeRemainingSeconds(params: {
  readonly deadlineMs: number;
  readonly serverOffsetMs: number;
  readonly clientNowMs: number;
}): number {
  const effectiveServerNowMs = params.clientNowMs + params.serverOffsetMs;
  const remainingMs = params.deadlineMs - effectiveServerNowMs;
  if (remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / 1000);
}

/** Tỷ lệ phần trăm thời gian còn lại (0–100) cho thanh hoặc vòng tiến trình (design-system.md §10). */
export function computeRemainingPercent(
  remainingSeconds: number,
  totalDurationSeconds: number,
): number {
  if (!Number.isFinite(totalDurationSeconds) || totalDurationSeconds <= 0) return 0;
  if (remainingSeconds <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((remainingSeconds / totalDurationSeconds) * 100)));
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function prefixOf(label?: string): string {
  const trimmed = label?.trim() ?? "";
  return trimmed === "" ? "" : `${trimmed}: `;
}

export function describeCountdown(
  rawRemainingSeconds: number,
  options: CountdownOptions = {},
): CountdownSnapshot {
  const mode = options.mode ?? "deadline";
  const remainingSeconds = Math.max(0, Math.trunc(rawRemainingSeconds));
  const criticalThreshold =
    options.criticalThresholdSeconds ??
    (mode === "session"
      ? (options.warningThresholdSeconds ?? SESSION_WARNING_SECONDS)
      : SESSION_WARNING_SECONDS);
  const warningThreshold = options.warningThresholdSeconds ?? DEADLINE_WARNING_SECONDS;
  const expiredText =
    options.expiredLabel?.trim() || (mode === "session" ? "Đã hết giờ" : "Đã hết hạn");
  const prefix = prefixOf(options.label);

  if (remainingSeconds <= 0) {
    const expiredSentence = `${prefix}${expiredText}`;
    return {
      remainingSeconds: 0,
      tone: "expired",
      statusLabel: expiredText,
      segments: [],
      criticalMaxSeconds: criticalThreshold,
      visualText: expiredText,
      spokenText: expiredSentence,
      milestoneKey: "expired",
      milestoneAnnouncement: expiredSentence,
    };
  }

  let tone: CountdownTone = "normal";
  if (remainingSeconds <= criticalThreshold) {
    tone = "critical";
  } else if (mode === "deadline" && remainingSeconds < warningThreshold) {
    tone = "warning";
  }

  const isAlerting = tone === "warning" || tone === "critical";
  const statusLabel = resolveStatusLabel(tone, mode, criticalThreshold, warningThreshold);
  const segments = buildSegments(remainingSeconds, mode, tone);
  const visualText = formatVisualCountdown(remainingSeconds, mode);
  const spokenDuration = formatSpokenDuration(remainingSeconds, mode);
  const warningPrefix = isAlerting ? "Cảnh báo sắp hết hạn, " : "";
  const spokenText = `${prefix}${warningPrefix}${spokenDuration}`;

  const milestone = buildMilestone(remainingSeconds, prefix, isAlerting);

  return {
    remainingSeconds,
    tone,
    statusLabel,
    segments,
    criticalMaxSeconds: criticalThreshold,
    visualText,
    spokenText,
    milestoneKey: milestone.key,
    milestoneAnnouncement: milestone.text,
  };
}

function resolveStatusLabel(
  tone: Exclude<CountdownTone, "expired">,
  mode: CountdownMode,
  criticalThreshold: number,
  warningThreshold: number,
): string {
  if (tone === "critical") {
    return `${criticalThreshold} giây cuối`;
  }
  if (tone === "warning") {
    const hours = Math.round(warningThreshold / 3600);
    return `Dưới ${hours} giờ`;
  }
  return mode === "session" ? "Đang diễn ra" : "Còn hạn";
}

function buildSegments(
  totalSeconds: number,
  mode: CountdownMode,
  tone: Exclude<CountdownTone, "expired">,
): readonly CountdownSegment[] {
  if (tone === "critical") {
    return [{ value: pad2(totalSeconds), unit: "giây" }];
  }

  if (mode === "session") {
    if (totalSeconds >= 3600) {
      const hours = Math.floor(totalSeconds / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;
      return [
        { value: pad2(hours), unit: "giờ" },
        { value: pad2(minutes), unit: "phút" },
        { value: pad2(seconds), unit: "giây" },
      ];
    }
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return [
      { value: pad2(minutes), unit: "phút" },
      { value: pad2(seconds), unit: "giây" },
    ];
  }

  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  return [
    { value: pad2(days), unit: "ngày" },
    { value: pad2(hours), unit: "giờ" },
    { value: pad2(minutes), unit: "phút" },
  ];
}

function formatVisualCountdown(totalSeconds: number, mode: CountdownMode): string {
  if (mode === "session") {
    if (totalSeconds >= 3600) {
      const hours = Math.floor(totalSeconds / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;
      return `Còn ${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
    }
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `Còn ${pad2(minutes)}:${pad2(seconds)}`;
  }

  if (totalSeconds >= 86_400) {
    const days = Math.floor(totalSeconds / 86_400);
    const hours = Math.floor((totalSeconds % 86_400) / 3600);
    // Từ 72 giờ trở lên chỉ cần số ngày; gần hơn thì thêm giờ. Giờ hạn đầy đủ luôn đứng cạnh đồng hồ.
    if (days >= 3 || hours === 0) return `Còn ${days} ngày`;
    return `Còn ${days} ngày ${hours} giờ`;
  }

  if (totalSeconds >= 3600) {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    return `Còn ${pad2(hours)}:${pad2(minutes)}`;
  }

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `Còn ${pad2(minutes)}:${pad2(seconds)}`;
}

function formatSpokenDuration(totalSeconds: number, mode: CountdownMode): string {
  if (mode === "deadline" && totalSeconds >= 86_400) {
    const days = Math.floor(totalSeconds / 86_400);
    const hours = Math.floor((totalSeconds % 86_400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const parts = [`${days} ngày`];
    if (hours > 0) parts.push(`${hours} giờ`);
    if (minutes > 0) parts.push(`${minutes} phút`);
    return `còn ${parts.join(" ")}`;
  }

  if (mode === "deadline" && totalSeconds >= 3600) {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const parts = [`${hours} giờ`];
    if (minutes > 0) parts.push(`${minutes} phút`);
    return `còn ${parts.join(" ")}`;
  }

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours} giờ`);
  if (minutes > 0) parts.push(`${minutes} phút`);
  if (seconds > 0 || parts.length === 0) parts.push(`${seconds} giây`);
  return `còn ${parts.join(" ")}`;
}

/**
 * Xác định mốc đọc cho `aria-live="polite"` (05-thiet-ke-ui.md §5.1):
 * - Trên 72 giờ: chỉ báo theo mốc ngày.
 * - Từ trên 60 phút đến 72 giờ: báo mỗi giờ một lần.
 * - Từ trên 30 giây đến 60 phút: báo mỗi phút một lần (`Math.ceil(s / 60)`).
 * - 30 giây cuối (`11..30s`): báo đúng 1 lần "còn 30 giây cuối".
 * - 10 giây cuối (`1..10s`): báo đúng 1 lần "còn 10 giây cuối".
 * Không bao giờ đổi khóa theo từng giây để trình đọc màn hình không đọc dồn dập.
 */
function buildMilestone(
  remainingSeconds: number,
  prefix: string,
  isWarning: boolean,
): { readonly key: string; readonly text: string } {
  const warn = isWarning ? "Cảnh báo, " : "";

  if (remainingSeconds <= 10) {
    return { key: "s:10", text: `${prefix}Cảnh báo, còn 10 giây cuối` };
  }
  if (remainingSeconds <= 30) {
    return { key: "s:30", text: `${prefix}Cảnh báo, còn 30 giây cuối` };
  }
  if (remainingSeconds <= 3600) {
    const minutes = Math.ceil(remainingSeconds / 60);
    return { key: `m:${minutes}`, text: `${prefix}${warn}còn ${minutes} phút` };
  }
  if (remainingSeconds < DEADLINE_WARNING_SECONDS) {
    const hours = Math.ceil(remainingSeconds / 3600);
    return { key: `h:${hours}`, text: `${prefix}${warn}còn ${hours} giờ` };
  }
  const days = Math.ceil(remainingSeconds / 86_400);
  return { key: `d:${days}`, text: `${prefix}còn ${days} ngày` };
}
