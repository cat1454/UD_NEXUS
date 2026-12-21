// Trường số chưa đọc và tin cuối dùng chung cho API-62 và API-53, cùng thân yêu cầu đánh dấu đã đọc
// (API-175, API-176) (N04, N06, T-367).
import { channelMessagePreview } from "@ud-nexus/core";
import type { ChannelUnreadSummary } from "@ud-nexus/db";
import { z } from "zod";

export const channelUnreadFields = {
  unreadCount: z.int().min(0).meta({ description: "Số tin của bên kia mà tôi chưa đọc" }),
  lastMessage: z
    .object({
      preview: z.string().meta({ description: "Tin cuối rút gọn một dòng, không kèm bí danh" }),
      sentAt: z.iso.datetime(),
      isMine: z.boolean(),
    })
    .nullable(),
};

export const markReadBody = z.strictObject({
  messageId: z.uuid().optional().meta({
    description: "Tin cuối đã đọc; bỏ trống để đánh dấu tới tin mới nhất của kênh",
  }),
});

const EMPTY: ChannelUnreadSummary = { unreadCount: 0, lastMessage: null };

export function toUnreadDto(summary: ChannelUnreadSummary | undefined) {
  const { unreadCount, lastMessage } = summary ?? EMPTY;
  return {
    unreadCount,
    lastMessage: lastMessage && {
      preview: channelMessagePreview(lastMessage.text),
      sentAt: lastMessage.createdAt.toISOString(),
      isMine: lastMessage.isMine,
    },
  };
}
