// Giao diện adapter của namespace /connections. Mỗi loại kênh (SAVED, FEED) đăng ký một adapter chứa
// toàn bộ chính sách riêng: ai là hai bên, thời hạn (7 ngày hay 72 giờ), chặn bí danh, lọc nội dung và
// cách lưu tin. Namespace chỉ điều phối phòng Socket.IO, phân quyền phiên, ack và phát sự kiện.
import type {
  ChannelMessageCreatedPayload,
  ChannelStatusChangedPayload,
  ConnectionChannelType,
} from "@ud-nexus/core";

export interface ChannelJoinDecision {
  /**
   * Kênh còn xem được nhưng không gửi được (vd. FEED hết 72 giờ, còn cửa sổ 24 giờ chọn Xem danh tính,
   * WS-13): socket vẫn vào phòng để nhận channel_status_changed.
   */
  readonly isReadOnly: boolean;
  readonly status: ChannelStatusChangedPayload;
}

export interface ChannelSendRequest {
  readonly channelId: string;
  readonly userId: string;
  readonly clientMsgId: string;
  readonly text: string;
  readonly now: Date;
}

export interface ChannelSendResult {
  readonly messageId: string;
  /** `null` khi gửi lại cùng clientMsgId: tin đã được phát lần đầu, không phát lại. */
  readonly payload: ChannelMessageCreatedPayload | null;
  /** Bên nhận tin (không gồm người gửi) để báo WS-22 vào phòng riêng (T-367); rỗng khi gửi lại. */
  readonly recipientIds: readonly string[];
}

export interface ConnectionChannelAdapter {
  readonly channelType: ConnectionChannelType;
  /**
   * Kiểm quyền vào phòng (chỉ hai bên của kênh, chưa bị chặn bí danh). `null` khi không được vào: namespace
   * trả NOT_FOUND, không lộ kênh có tồn tại hay không.
   */
  authorizeJoin(channelId: string, userId: string, now: Date): Promise<ChannelJoinDecision | null>;
  /**
   * Gửi một tin. Ném `ApiError` khi không gửi được (NOT_FOUND, ANON_RESTRICTED, CONTENT_FILTERED,
   * CONNECTION_NOT_OPEN...). Không phát sự kiện: namespace phát `payload` cho phòng sau khi adapter trả về.
   */
  sendMessage(request: ChannelSendRequest): Promise<ChannelSendResult>;
  /** Trạng thái hiện tại cho bên của kênh; `null` khi người này không thuộc kênh. */
  readStatus(
    channelId: string,
    userId: string,
    now: Date,
  ): Promise<ChannelStatusChangedPayload | null>;
}

export type ConnectionChannelAdapters = ReadonlyMap<
  ConnectionChannelType,
  ConnectionChannelAdapter
>;

export function createAdapterRegistry(
  adapters: readonly ConnectionChannelAdapter[],
): ConnectionChannelAdapters {
  const registry = new Map<ConnectionChannelType, ConnectionChannelAdapter>();
  for (const adapter of adapters) {
    if (registry.has(adapter.channelType)) {
      throw new Error(`Adapter kênh ${adapter.channelType} đã được đăng ký`);
    }
    registry.set(adapter.channelType, adapter);
  }
  return registry;
}
