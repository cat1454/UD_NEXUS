// Hàng đợi ghi tùy chọn kênh nhận (SC-19): mỗi nhóm chỉ có một lượt ghi đang chạy. Bấm nhanh nhiều lần thì
// gộp lại thành lựa chọn cuối cùng, nên phản hồi về lệch thứ tự không ghi đè lựa chọn mới.

export type PreferenceStatus = "saving" | "saved" | "error";

export interface PreferenceUpdate {
  readonly channels: readonly string[];
  readonly status: PreferenceStatus;
  /** Lỗi của lượt ghi cuối; chỉ có khi `status` là `error`. */
  readonly error?: unknown;
}

interface GroupState {
  confirmed: readonly string[];
  desired: readonly string[];
  running: Promise<void> | null;
}

export interface PreferenceQueueOptions {
  /** Ghi toàn bộ kênh của một nhóm, trả về kênh máy chủ đã lưu. */
  readonly save: (group: string, channels: readonly string[]) => Promise<readonly string[]>;
  readonly onChange: (group: string, update: PreferenceUpdate) => void;
}

export interface PreferenceQueue {
  /** Nạp giá trị máy chủ vừa trả; bỏ qua nhóm đang ghi dở. */
  readonly load: (group: string, channels: readonly string[]) => void;
  /** Đổi một kênh trên lựa chọn mới nhất. Promise xong khi nhóm không còn lượt ghi nào. */
  readonly toggle: (group: string, channel: string, enabled: boolean) => Promise<void>;
}

export function createPreferenceQueue({ save, onChange }: PreferenceQueueOptions): PreferenceQueue {
  const groups = new Map<string, GroupState>();

  async function flush(group: string, state: GroupState): Promise<void> {
    for (;;) {
      const sent = state.desired;
      try {
        state.confirmed = await save(group, sent);
      } catch (error) {
        // Đã có lựa chọn mới hơn thì ghi tiếp lựa chọn đó thay vì báo lỗi của lượt cũ.
        if (state.desired !== sent) continue;
        state.desired = state.confirmed;
        onChange(group, { channels: state.confirmed, status: "error", error });
        return;
      }
      if (state.desired !== sent) continue;
      state.desired = state.confirmed;
      onChange(group, { channels: state.confirmed, status: "saved" });
      return;
    }
  }

  return {
    load(group, channels) {
      if (groups.get(group)?.running) return;
      groups.set(group, { confirmed: channels, desired: channels, running: null });
    },
    toggle(group, channel, enabled) {
      const state = groups.get(group);
      if (!state) return Promise.resolve();
      state.desired = enabled
        ? [...new Set([...state.desired, channel])]
        : state.desired.filter((item) => item !== channel);
      onChange(group, { channels: state.desired, status: "saving" });
      state.running ??= flush(group, state).finally(() => {
        state.running = null;
      });
      return state.running;
    },
  };
}
