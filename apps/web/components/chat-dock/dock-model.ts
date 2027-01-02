// Mô hình thuần của khung trò chuyện nổi (kiểu Facebook web): các cuộc trò chuyện đang mở ở góc dưới bên
// phải, tối đa hai khung mở cạnh nhau, còn lại thu thành bong bóng bí danh phía trên nút "Tin nhắn".
// Không phụ thuộc React hay trình duyệt để kiểm thử được bằng hàm thuần.
import { isFocusScreen } from "@/components/shell/navigation";

/** Hai nguồn kênh: kênh 72 giờ từ Bảng tin và kênh 7 ngày sau phiên ghép đội. */
export type DockKind = "feed" | "saved";

export interface DockConversationRef {
  readonly kind: DockKind;
  readonly id: string;
  /** Bí danh bên kia (không bao giờ là tên thật khi chưa cùng xem danh tính). */
  readonly alias: string;
}

export interface DockEntry extends DockConversationRef {
  readonly key: string;
  readonly minimized: boolean;
  /** Mốc `createdAt` của tin mới nhất đã thấy; `null` = lấy tin tải đầu tiên làm mốc. */
  readonly seenAt: string | null;
  /** Số tin chưa đọc khi đang thu nhỏ (do khung báo lên, không lưu xuống sessionStorage). */
  readonly unread: number;
  /** Lúc vừa mở hoặc vừa thu nhỏ (ms); khác 0 thì khung chạy hiệu ứng, về 0 sau khi hiệu ứng xong. */
  readonly changedAt: number;
  /** Lúc số chưa đọc vừa tăng (ms); khác 0 thì huy hiệu nảy nhẹ một lần. */
  readonly bumpedAt: number;
  /** Lúc khung tự bật lên vì có tin mới (ms); khác 0 thì đầu khung có vạch xanh báo tin mới. */
  readonly poppedAt: number;
}

export interface DockState {
  /** Thứ tự từ mới tương tác nhất tới cũ nhất. */
  readonly entries: readonly DockEntry[];
}

export const DOCK_MAX_EXPANDED = 2;
/** Hẹp hơn mức này thì hai khung cạnh nhau che gần hết trang, nên chỉ mở một khung. */
export const DOCK_TWO_WINDOWS_QUERY = "(min-width: 1600px)";
/** Mỗi cuộc trò chuyện giữ một kết nối nhận tin, nên giới hạn số cuộc trong khung nổi. */
export const DOCK_MAX_ENTRIES = 6;
export const DOCK_STORAGE_KEY = "ud:chat-dock:v1";
/** Chỉ hiện khung nổi từ lg (1024 px) với chuột; nhỏ hơn thì mở trang đầy đủ. */
export const DOCK_MEDIA_QUERY = "(min-width: 1024px) and (pointer: fine)";
/** Sau khoảng này kho xóa mốc hiệu ứng (`settle`). */
export const DOCK_ANIMATION_WINDOW_MS = 600;

export const EMPTY_DOCK: DockState = { entries: [] };

export type DockAction =
  | { readonly type: "open"; readonly conversation: DockConversationRef; readonly now: number }
  | { readonly type: "minimize"; readonly key: string; readonly now: number }
  | { readonly type: "close"; readonly key: string }
  | { readonly type: "seen"; readonly key: string; readonly seenAt: string }
  | { readonly type: "unread"; readonly key: string; readonly count: number; readonly now: number }
  | { readonly type: "alias"; readonly key: string; readonly alias: string }
  /** Cuộc đang thu nhỏ có tin mới: bật khung lên như ứng dụng nhắn tin, không lấy focus. */
  | { readonly type: "pop"; readonly key: string; readonly now: number }
  /** Hết thời gian báo tin mới: bỏ vạch xanh trên đầu khung. */
  | { readonly type: "unpop"; readonly key: string }
  /** Hết thời gian hiệu ứng: xóa mốc để khung gắn lại sau khi chuyển trang không chạy lại hiệu ứng. */
  | { readonly type: "settle" }
  | { readonly type: "hydrate"; readonly state: DockState };

export function dockKey(kind: DockKind, id: string): string {
  return `${kind}:${id.toLowerCase()}`;
}

export function conversationHref(ref: Pick<DockConversationRef, "kind" | "id">): string {
  return ref.kind === "feed"
    ? `/connections/${encodeURIComponent(ref.id)}`
    : `/saved-connections/${encodeURIComponent(ref.id)}`;
}

/** Khóa của cuộc trò chuyện đang mở ở dạng trang đầy đủ, để không hiện trùng trong khung nổi. */
export function fullPageKey(path: string): string | null {
  const match = /^\/(connections|saved-connections)\/([^/?#]+)$/.exec(path);
  if (!match) return null;
  return dockKey(match[1] === "connections" ? "feed" : "saved", decodeURIComponent(match[2]!));
}

/** Khung nổi ẩn hẳn trên màn hình nhỏ, với khách và ở màn tập trung một việc. */
export function isDockHidden(path: string, isDesktop: boolean, signedIn = true): boolean {
  return !signedIn || !isDesktop || isFocusScreen(path);
}

function withoutKey(entries: readonly DockEntry[], key: string): DockEntry[] {
  return entries.filter((entry) => entry.key !== key);
}

/** Giữ tối đa `DOCK_MAX_EXPANDED` khung mở: khung mở lâu nhất (cuối danh sách) bị thu nhỏ. */
function enforceExpandedLimit(entries: DockEntry[], now: number): DockEntry[] {
  let expanded = 0;
  return entries.map((entry) => {
    if (entry.minimized) return entry;
    expanded += 1;
    return expanded > DOCK_MAX_EXPANDED ? { ...entry, minimized: true, changedAt: now } : entry;
  });
}

export function dockReducer(state: DockState, action: DockAction): DockState {
  switch (action.type) {
    case "open": {
      const { conversation, now } = action;
      const key = dockKey(conversation.kind, conversation.id);
      const existing = state.entries.find((entry) => entry.key === key);
      const opened: DockEntry = {
        key,
        kind: conversation.kind,
        id: conversation.id,
        alias: conversation.alias || existing?.alias || "",
        minimized: false,
        seenAt: existing?.seenAt ?? null,
        unread: 0,
        changedAt: existing && !existing.minimized ? existing.changedAt : now,
        bumpedAt: existing?.bumpedAt ?? 0,
        poppedAt: 0,
      };
      const entries = enforceExpandedLimit([opened, ...withoutKey(state.entries, key)], now);
      return { entries: entries.slice(0, DOCK_MAX_ENTRIES) };
    }
    case "minimize": {
      if (!state.entries.some((entry) => entry.key === action.key && !entry.minimized)) {
        return state;
      }
      return {
        entries: state.entries.map((entry) =>
          entry.key === action.key ? { ...entry, minimized: true, changedAt: action.now } : entry,
        ),
      };
    }
    case "close": {
      if (!state.entries.some((entry) => entry.key === action.key)) return state;
      return { entries: withoutKey(state.entries, action.key) };
    }
    case "seen": {
      const target = state.entries.find((entry) => entry.key === action.key);
      if (!target || target.seenAt === action.seenAt) return state;
      if (target.seenAt && Date.parse(target.seenAt) >= Date.parse(action.seenAt)) return state;
      return {
        entries: state.entries.map((entry) =>
          entry.key === action.key ? { ...entry, seenAt: action.seenAt } : entry,
        ),
      };
    }
    case "unread": {
      const target = state.entries.find((entry) => entry.key === action.key);
      const count = Math.max(0, Math.floor(action.count));
      if (!target || target.unread === count) return state;
      return {
        entries: state.entries.map((entry) =>
          entry.key === action.key
            ? {
                ...entry,
                unread: count,
                bumpedAt: count > entry.unread ? action.now : entry.bumpedAt,
              }
            : entry,
        ),
      };
    }
    case "alias": {
      const target = state.entries.find((entry) => entry.key === action.key);
      if (!target || !action.alias || target.alias === action.alias) return state;
      return {
        entries: state.entries.map((entry) =>
          entry.key === action.key ? { ...entry, alias: action.alias } : entry,
        ),
      };
    }
    case "pop": {
      const target = state.entries.find((entry) => entry.key === action.key);
      if (!target || !target.minimized) return state;
      const popped: DockEntry = {
        ...target,
        minimized: false,
        changedAt: action.now,
        poppedAt: action.now,
      };
      return {
        entries: enforceExpandedLimit(
          [popped, ...withoutKey(state.entries, action.key)],
          action.now,
        ),
      };
    }
    case "unpop": {
      const target = state.entries.find((entry) => entry.key === action.key);
      if (!target || target.poppedAt === 0) return state;
      return {
        entries: state.entries.map((entry) =>
          entry.key === action.key ? { ...entry, poppedAt: 0 } : entry,
        ),
      };
    }
    case "settle": {
      if (!state.entries.some((entry) => entry.changedAt !== 0 || entry.bumpedAt !== 0))
        return state;
      return {
        entries: state.entries.map((entry) =>
          entry.changedAt !== 0 || entry.bumpedAt !== 0
            ? { ...entry, changedAt: 0, bumpedAt: 0 }
            : entry,
        ),
      };
    }
    case "hydrate":
      return action.state;
  }
}

export interface DockLayout {
  /** Khung đang mở, theo thứ tự hiển thị từ trái sang phải (khung mới nhất sát cột bong bóng). */
  readonly windows: readonly DockEntry[];
  /** Bong bóng bí danh, từ trên xuống dưới (mới thu nhỏ nhất nằm dưới cùng, sát nút Tin nhắn). */
  readonly bubbles: readonly DockEntry[];
}

/** Chia các cuộc trò chuyện thành khung mở và bong bóng; bỏ cuộc đang mở ở trang đầy đủ. */
export function dockLayout(state: DockState, hiddenKey: string | null = null): DockLayout {
  const visible = state.entries.filter((entry) => entry.key !== hiddenKey);
  const windows = visible.filter((entry) => !entry.minimized).slice(0, DOCK_MAX_EXPANDED);
  const bubbles = visible.filter((entry) => !windows.includes(entry));
  return { windows: [...windows].reverse(), bubbles: [...bubbles].reverse() };
}

export function totalUnread(state: DockState): number {
  return state.entries.reduce((sum, entry) => sum + (entry.minimized ? entry.unread : 0), 0);
}

/** Số tin của bên kia đến sau mốc đã thấy. */
export function countUnread(
  messages: readonly { readonly isMine: boolean; readonly createdAt: string }[],
  seenAt: string | null,
): number {
  if (!seenAt) return 0;
  const seenMs = Date.parse(seenAt);
  if (!Number.isFinite(seenMs)) return 0;
  return messages.filter((m) => !m.isMine && Date.parse(m.createdAt) > seenMs).length;
}

export function isRecent(at: number, now: number): boolean {
  return at > 0 && now - at >= 0 && now - at < DOCK_ANIMATION_WINDOW_MS;
}

interface StoredEntry {
  readonly kind: DockKind;
  readonly id: string;
  readonly alias: string;
  readonly minimized: boolean;
  readonly seenAt: string | null;
}

export function serializeDock(state: DockState): string {
  const stored: StoredEntry[] = state.entries.map((entry) => ({
    kind: entry.kind,
    id: entry.id,
    alias: entry.alias,
    minimized: entry.minimized,
    seenAt: entry.seenAt,
  }));
  return JSON.stringify(stored);
}

const ID_PATTERN = /^[0-9a-zA-Z-]{1,64}$/;

/** Đọc lại trạng thái đã lưu; dữ liệu hỏng hoặc lạ thì bỏ qua từng mục, không ném lỗi. */
export function parseDock(raw: string | null): DockState {
  if (!raw) return EMPTY_DOCK;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return EMPTY_DOCK;
  }
  if (!Array.isArray(value)) return EMPTY_DOCK;
  const entries: DockEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const kind = record.kind;
    const id = record.id;
    if ((kind !== "feed" && kind !== "saved") || typeof id !== "string" || !ID_PATTERN.test(id))
      continue;
    const key = dockKey(kind, id);
    if (entries.some((entry) => entry.key === key)) continue;
    entries.push({
      key,
      kind,
      id,
      alias: typeof record.alias === "string" ? record.alias.slice(0, 80) : "",
      minimized: record.minimized === true,
      seenAt: typeof record.seenAt === "string" ? record.seenAt : null,
      unread: 0,
      changedAt: 0,
      bumpedAt: 0,
      poppedAt: 0,
    });
  }
  return { entries: enforceExpandedLimit(entries.slice(0, DOCK_MAX_ENTRIES), 0) };
}
