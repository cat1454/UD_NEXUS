export function computeServerOffsetMs(serverTimeIso: string, clientNowMs: number): number {
  const serverMs = Date.parse(serverTimeIso);
  if (Number.isNaN(serverMs)) return 0;
  return serverMs - clientNowMs;
}

export function secondsRemaining(
  phaseEndsAtMs: number,
  serverOffsetMs: number,
  clientNowMs: number,
): number {
  const estimatedServerNowMs = clientNowMs + serverOffsetMs;
  return Math.max(0, Math.ceil((phaseEndsAtMs - estimatedServerNowMs) / 1000));
}

export function formatMmSs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatTimerSpoken(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  if (clamped === 0) return "Đã hết giờ thảo luận.";
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  if (minutes > 0 && seconds > 0) return `Còn ${minutes} phút ${seconds} giây.`;
  if (minutes > 0) return `Còn ${minutes} phút.`;
  return `Còn ${seconds} giây.`;
}

export function milestoneAnnouncementFor(seconds: number, phaseLabel = "thảo luận"): string | null {
  if (seconds === 60) return `Còn 1 phút trước khi kết thúc ${phaseLabel}.`;
  if (seconds === 10) return `Còn 10 giây trước khi kết thúc ${phaseLabel}.`;
  if (seconds === 0) return `Đã hết thời gian ${phaseLabel}.`;
  return null;
}
