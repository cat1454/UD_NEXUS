import type { DropRoomOutcomePayload } from "@ud-nexus/core";

export type DropChoiceValue = "REVEAL" | "SAVE_CONNECTION" | "END";

export const DROP_CHOICE_VALUES: readonly DropChoiceValue[] = ["REVEAL", "SAVE_CONNECTION", "END"];

export function revealLabel(side: string): string {
  if (side === "TEAM") return "Mời vào đội";
  if (side === "CANDIDATE") return "Vào đội";
  return "Xem danh tính và lập đội";
}

export function choiceOptionDescription(choice: DropChoiceValue, side: string): string {
  if (choice === "SAVE_CONNECTION") {
    return "Nhắn tiếp ẩn danh trong 7 ngày rồi quyết định sau.";
  }
  if (choice === "END") {
    return "Phòng đóng, không ai liên lạc lại. Bạn vẫn nhận Thẻ tổng kết riêng tư.";
  }
  if (side === "TEAM") {
    return "Nếu ứng viên cũng chọn Vào đội, bạn ấy vào đội ngay và hai bên thấy họ tên, trường của nhau.";
  }
  if (side === "CANDIDATE") {
    return "Nếu Trưởng nhóm cũng mời, bạn vào đội ngay và hai bên thấy họ tên, trường của nhau.";
  }
  return "Nếu người kia cũng chọn, hai bạn thấy họ tên, trường của nhau và cùng lập đội mới.";
}

/**
 * Quy tắc chung của bước lựa chọn (packages/core `decideDropOutcome`): kết quả là lựa chọn thấp hơn
 * của hai người quyết định theo thứ tự Kết thúc < Lưu kết nối < Lộ diện; chưa chọn tính là Kết thúc.
 */
/** Quy tắc của bước chọn, mỗi dòng một hệ quả. */
export const DROP_CHOICE_RULES = [
  "Bên kia không thấy bạn chọn gì.",
  "Hai bên chọn khác nhau thì lấy mức nhẹ hơn, theo thứ tự: Kết thúc, Lưu kết nối, Lập đội.",
  "Hết giờ mà chưa chọn thì tính là Kết thúc.",
] as const;

export function choiceLabel(choice: DropChoiceValue, side: string): string {
  if (choice === "REVEAL") return revealLabel(side);
  if (choice === "SAVE_CONNECTION") return "Lưu kết nối 7 ngày";
  return "Kết thúc";
}

export const OUTCOME_TITLES: Record<DropRoomOutcomePayload["outcome"], string> = {
  TEAM_FORMED: "Đã lập đội mới",
  CANDIDATE_JOINED: "Đã nhận ứng viên vào đội",
  CONNECTION_SAVED: "Đã lưu kết nối 7 ngày",
  ENDED: "Phiên đã kết thúc",
};

export function outcomeSummary(outcome: DropRoomOutcomePayload["outcome"]): string {
  switch (outcome) {
    case "TEAM_FORMED":
      return "Hai bạn đều đồng ý xem danh tính và lập đội. Chỉ họ tên và trường được chia sẻ; email và MSSV luôn được bảo vệ.";
    case "CANDIDATE_JOINED":
      return "Hai bên đã đồng ý ghép đội. Thành viên mới đã được thêm vào Không gian đội.";
    case "CONNECTION_SAVED":
      return "Hai bên vẫn giữ ẩn danh và có thể tiếp tục trao đổi trong 7 ngày tại kênh kết nối riêng.";
    case "ENDED":
      return "Phiên khép lại tại đây. Không có danh tính hay lựa chọn riêng tư nào được tiết lộ.";
  }
}

export function computeOffsetMs(serverTimeIso: string, clientNowMs: number): number {
  const serverMs = Date.parse(serverTimeIso);
  if (Number.isNaN(serverMs)) return 0;
  return serverMs - clientNowMs;
}

export function remainingSecondsFromServer(
  deadlineIso: string,
  serverOffsetMs: number,
  clientNowMs: number,
): number {
  const deadlineMs = Date.parse(deadlineIso);
  if (Number.isNaN(deadlineMs)) return 0;
  return Math.max(0, Math.ceil((deadlineMs - (clientNowMs + serverOffsetMs)) / 1000));
}

export function formatMmSs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(clamped / 60)}:${String(clamped % 60).padStart(2, "0")}`;
}

export function formatTimerSpoken(totalSeconds: number, phaseLabel = "lựa chọn"): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  if (clamped === 0) return `Đã hết thời gian ${phaseLabel}.`;
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  if (minutes > 0 && seconds > 0) return `Còn ${minutes} phút ${seconds} giây để ${phaseLabel}.`;
  if (minutes > 0) return `Còn ${minutes} phút để ${phaseLabel}.`;
  return `Còn ${seconds} giây để ${phaseLabel}.`;
}

export function formatRemainingDuration(expiresAtIso: string, nowMs: number): string {
  const diffMs = Date.parse(expiresAtIso) - nowMs;
  if (Number.isNaN(diffMs) || diffMs <= 0) return "Đã hết hạn";
  const totalMinutes = Math.ceil(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `Còn ${days} ngày ${hours} giờ`;
  if (hours > 0) return `Còn ${hours} giờ ${minutes} phút`;
  return `Còn ${minutes} phút`;
}

export function formatDateTimeGmt7(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return (
    new Intl.DateTimeFormat("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Ho_Chi_Minh",
    }).format(date) + " (GMT+7)"
  );
}
