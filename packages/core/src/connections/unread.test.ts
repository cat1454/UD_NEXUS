import { describe, expect, it } from "vitest";

import { CHANNEL_PREVIEW_MAX_LENGTH, channelMessagePreview } from "./unread";

describe("channelMessagePreview", () => {
  it("giữ nguyên tin ngắn, gộp xuống dòng thành dấu cách", () => {
    expect(channelMessagePreview("  Chào bạn\n\nmai họp nhé ")).toBe("Chào bạn mai họp nhé");
  });

  it("cắt tin dài theo code point và thêm dấu …", () => {
    const preview = channelMessagePreview("💡".repeat(CHANNEL_PREVIEW_MAX_LENGTH + 5));
    expect(Array.from(preview)).toHaveLength(CHANNEL_PREVIEW_MAX_LENGTH);
    expect(preview.endsWith("…")).toBe(true);
  });

  it("tin đúng bằng giới hạn không bị cắt", () => {
    const text = "a".repeat(CHANNEL_PREVIEW_MAX_LENGTH);
    expect(channelMessagePreview(text)).toBe(text);
  });
});
