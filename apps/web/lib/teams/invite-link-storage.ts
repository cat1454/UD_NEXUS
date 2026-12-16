// Lưu tạm đường dẫn mời một lần (chỉ trả từ API-21/API-23) trong phiên tab hiện tại.
// Ràng buộc chặt theo (teamId, userId, inviteCode, expiresAt) để không bao giờ lộ đường dẫn của
// tài khoản khác sau khi đổi tài khoản/đăng xuất, hoặc trả đường dẫn cũ sau khi mã đã bị tạo lại ở tab/thiết bị khác.
// Không ghi vào localStorage hay log để tránh tồn lưu raw token sau khi đóng tab.

const STORAGE_PREFIX = "ud_nexus:team_invite_link:v1:";

interface StoredInviteLink {
  readonly userId: string;
  readonly inviteCode: string;
  readonly link: string;
  readonly expiresAt: string;
}

export interface RememberInviteLinkInput {
  readonly teamId: string;
  readonly userId: string;
  readonly inviteCode: string;
  readonly inviteLink: string;
  readonly expiresAt: string;
}

export interface ReadInviteLinkInput {
  readonly teamId: string;
  readonly userId: string;
  /** Mã mời hiện hành từ API-22; nếu lệch với bản lưu tạm nghĩa là mã đã bị tạo lại ở nơi khác. */
  readonly expectedInviteCode: string;
  /** Mốc hết hạn hiện hành từ API-22; nếu lệch sẽ hủy bản lưu tạm cũ. */
  readonly expectedExpiresAt?: string;
  readonly nowMs?: number;
}

function getSessionStorage(storageOverride?: Storage | null): Storage | null {
  if (storageOverride !== undefined) return storageOverride;
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function listInviteLinkKeys(storage: Storage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key !== null && key.startsWith(STORAGE_PREFIX)) {
      keys.push(key);
    }
  }
  return keys;
}

export function rememberOneTimeInviteLink(
  input: RememberInviteLinkInput,
  storageOverride?: Storage | null,
): void {
  const storage = getSessionStorage(storageOverride);
  if (storage === null) return;
  try {
    // Dọn trước mọi bản lưu còn sót từ tài khoản khác trong cùng tab.
    purgeForeignInviteLinks(input.userId, storage);
    const payload: StoredInviteLink = {
      userId: input.userId,
      inviteCode: input.inviteCode,
      link: input.inviteLink,
      expiresAt: input.expiresAt,
    };
    storage.setItem(`${STORAGE_PREFIX}${input.teamId}`, JSON.stringify(payload));
  } catch {
    // Bỏ qua khi trình duyệt khóa sessionStorage (chế độ ẩn danh nghiêm ngặt).
  }
}

export function readOneTimeInviteLink(
  input: ReadInviteLinkInput,
  storageOverride?: Storage | null,
): string | null {
  const storage = getSessionStorage(storageOverride);
  if (storage === null) return null;
  const key = `${STORAGE_PREFIX}${input.teamId}`;
  const nowMs = input.nowMs ?? Date.now();
  try {
    const raw = storage.getItem(key);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<StoredInviteLink>;
    if (
      typeof parsed.userId !== "string" ||
      typeof parsed.inviteCode !== "string" ||
      typeof parsed.link !== "string" ||
      typeof parsed.expiresAt !== "string"
    ) {
      storage.removeItem(key);
      return null;
    }
    if (parsed.userId !== input.userId) {
      storage.removeItem(key);
      return null;
    }
    if (parsed.inviteCode !== input.expectedInviteCode) {
      storage.removeItem(key);
      return null;
    }
    if (input.expectedExpiresAt !== undefined && parsed.expiresAt !== input.expectedExpiresAt) {
      storage.removeItem(key);
      return null;
    }
    const expiresMs = Date.parse(parsed.expiresAt);
    if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
      storage.removeItem(key);
      return null;
    }
    return parsed.link;
  } catch {
    storage.removeItem(key);
    return null;
  }
}

export function clearOneTimeInviteLink(teamId: string, storageOverride?: Storage | null): void {
  const storage = getSessionStorage(storageOverride);
  if (storage === null) return;
  try {
    storage.removeItem(`${STORAGE_PREFIX}${teamId}`);
  } catch {
    // Bỏ qua lỗi quyền truy cập storage.
  }
}

/** Xóa mọi đường dẫn mời lưu tạm trong tab (dùng khi 401/hết phiên, bị khóa tài khoản hoặc đăng xuất). */
export function clearAllOneTimeInviteLinks(storageOverride?: Storage | null): void {
  const storage = getSessionStorage(storageOverride);
  if (storage === null) return;
  try {
    for (const key of listInviteLinkKeys(storage)) {
      storage.removeItem(key);
    }
  } catch {
    // Bỏ qua lỗi quyền truy cập storage.
  }
}

/** Xóa mọi đường dẫn mời không thuộc tài khoản đang đăng nhập hiện tại (chống rò rỉ khi đổi tài khoản cùng tab). */
export function purgeForeignInviteLinks(
  activeUserId: string,
  storageOverride?: Storage | null,
): void {
  const storage = getSessionStorage(storageOverride);
  if (storage === null) return;
  try {
    for (const key of listInviteLinkKeys(storage)) {
      const raw = storage.getItem(key);
      if (raw === null) continue;
      try {
        const parsed = JSON.parse(raw) as Partial<StoredInviteLink>;
        if (parsed.userId !== activeUserId) {
          storage.removeItem(key);
        }
      } catch {
        storage.removeItem(key);
      }
    }
  } catch {
    // Bỏ qua lỗi quyền truy cập storage.
  }
}
