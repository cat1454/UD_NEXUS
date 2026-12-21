// Số tin chưa đọc và tin cuối của từng cuộc trò chuyện (N04, N06, T-367), lấy từ API-62 và API-53.

export interface ChannelLastMessage {
  readonly preview: string;
  readonly sentAt: string;
  readonly isMine: boolean;
}

/** Trường thêm vào mỗi kênh trong API-62/API-53; tùy chọn để đọc được bản API cũ hơn. */
export interface ChannelUnreadInfo {
  readonly unreadCount?: number;
  readonly lastMessage?: ChannelLastMessage | null;
}

/** Dòng tin cuối dưới tên người: tin của mình có tiền tố "Bạn:", chưa có tin thì `null`. */
export function lastMessageLine(lastMessage: ChannelLastMessage | null): string | null {
  if (lastMessage === null) return null;
  return lastMessage.isMine ? `Bạn: ${lastMessage.preview}` : lastMessage.preview;
}

export function sumUnread(items: readonly { readonly unreadCount: number }[]): number {
  return items.reduce((total, item) => total + item.unreadCount, 0);
}
