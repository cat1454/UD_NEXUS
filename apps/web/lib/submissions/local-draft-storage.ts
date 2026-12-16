// Bảo toàn bản nháp cục bộ theo từng (userId, submissionId) và điều phối nhịp tự lưu giữa nhiều tab
// trên cùng một tài khoản (T-074, T-112). Không lưu dữ liệu giữa các tài khoản khác nhau.

export interface LocalDraftSnapshot {
  readonly version: 1;
  readonly submissionId: string;
  readonly userId: string;
  readonly baseVersion: number;
  readonly fields: Record<string, string>;
  readonly linkValues: Record<string, string>;
  readonly updatedAtMs: number;
}

const DRAFT_STORAGE_PREFIX = "ud_nexus:submission_draft:v1";
const CROSS_TAB_AUTOSAVE_PREFIX = "ud_nexus:submission_autosave_at:v1";

/** Khoảng cách tối thiểu giữa hai lần tự lưu qua các tab của cùng một tài khoản (T-112: ~1 lần / 2 giây). */
export const CROSS_TAB_AUTOSAVE_MIN_INTERVAL_MS = 2200;

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function buildLocalDraftStorageKey(userId: string, submissionId: string): string {
  return `${DRAFT_STORAGE_PREFIX}:${userId}:${submissionId}`;
}

export function buildCrossTabAutosaveKey(userId: string): string {
  return `${CROSS_TAB_AUTOSAVE_PREFIX}:${userId}`;
}

function isStringRecord(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((item) => typeof item === "string");
}

export function readLocalDraftSnapshot(
  userId: string,
  submissionId: string,
): LocalDraftSnapshot | null {
  const storage = getStorage();
  if (storage === null) return null;
  try {
    const raw = storage.getItem(buildLocalDraftStorageKey(userId, submissionId));
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (
      record.version !== 1 ||
      record.submissionId !== submissionId ||
      record.userId !== userId ||
      typeof record.baseVersion !== "number" ||
      !Number.isInteger(record.baseVersion) ||
      record.baseVersion < 0 ||
      typeof record.updatedAtMs !== "number" ||
      !Number.isFinite(record.updatedAtMs) ||
      !isStringRecord(record.fields) ||
      !isStringRecord(record.linkValues)
    ) {
      return null;
    }
    return {
      version: 1,
      submissionId,
      userId,
      baseVersion: record.baseVersion,
      fields: record.fields,
      linkValues: record.linkValues,
      updatedAtMs: record.updatedAtMs,
    };
  } catch {
    return null;
  }
}

export function writeLocalDraftSnapshot(snapshot: Omit<LocalDraftSnapshot, "version">): boolean {
  const storage = getStorage();
  if (storage === null) return false;
  try {
    const payload: LocalDraftSnapshot = {
      version: 1,
      ...snapshot,
    };
    storage.setItem(
      buildLocalDraftStorageKey(snapshot.userId, snapshot.submissionId),
      JSON.stringify(payload),
    );
    return true;
  } catch {
    return false;
  }
}

export function clearLocalDraftSnapshot(userId: string, submissionId: string): void {
  const storage = getStorage();
  if (storage === null) return;
  try {
    storage.removeItem(buildLocalDraftStorageKey(userId, submissionId));
  } catch {
    // Bỏ qua nếu trình duyệt chặn quyền ghi localStorage.
  }
}

/** Trả về số mili-giây cần chờ thêm trước khi tab hiện tại gửi AUTOSAVE, tránh gửi dồn nhiều tab (T-112). */
export function computeCrossTabAutosaveWaitMs(
  userId: string,
  nowMs: number = Date.now(),
  minIntervalMs: number = CROSS_TAB_AUTOSAVE_MIN_INTERVAL_MS,
): number {
  const storage = getStorage();
  if (storage === null) return 0;
  try {
    const raw = storage.getItem(buildCrossTabAutosaveKey(userId));
    if (raw === null) return 0;
    const lastMs = Number(raw);
    if (!Number.isFinite(lastMs)) return 0;
    const elapsed = nowMs - lastMs;
    if (elapsed < 0 || elapsed >= minIntervalMs) return 0;
    return minIntervalMs - elapsed;
  } catch {
    return 0;
  }
}

/** Ghi dấu thời điểm gửi AUTOSAVE mới nhất của tài khoản để các tab khác tự giãn nhịp. */
export function markCrossTabAutosaveSent(userId: string, nowMs: number = Date.now()): void {
  const storage = getStorage();
  if (storage === null) return;
  try {
    storage.setItem(buildCrossTabAutosaveKey(userId), String(nowMs));
  } catch {
    // Bỏ qua lỗi quota / chế độ ẩn danh.
  }
}
