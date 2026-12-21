import { describe, expect, it } from "vitest";

import {
  aliasInitials,
  connectRole,
  feedPostsUrl,
  reactionButtonLabel,
  reactionSummary,
  relativeTime,
  remainingLabel,
} from "./feed-model";

const NOW = Date.parse("2026-12-21T02:00:00Z");

describe("feed-model", () => {
  it("lấy hai chữ đầu của bí danh", () => {
    expect(aliasInitials("Rái cá Dữ liệu")).toBe("RL");
    expect(aliasInitials("Sao")).toBe("S");
    expect(aliasInitials("  ")).toBe("?");
  });

  it("ghi thời gian tương đối", () => {
    expect(relativeTime("2026-12-21T01:59:40Z", NOW)).toBe("Vừa xong");
    expect(relativeTime("2026-12-21T01:55:00Z", NOW)).toBe("5 phút trước");
    expect(relativeTime("2026-12-21T00:00:00Z", NOW)).toBe("2 giờ trước");
    expect(relativeTime("2026-12-20T01:00:00Z", NOW)).toBe("Hôm qua");
    expect(relativeTime("2026-12-18T01:00:00Z", NOW)).toBe("3 ngày trước");
    expect(relativeTime("2026-12-01T01:00:00Z", NOW)).toBe("01/12");
  });

  it("ghi thời gian còn lại, trả null khi đã qua", () => {
    expect(remainingLabel("2026-12-21T02:12:00Z", NOW)).toBe("Còn 12 phút");
    expect(remainingLabel("2026-12-21T07:39:00Z", NOW)).toBe("Còn 5 giờ 39 phút");
    expect(remainingLabel("2026-12-21T21:00:00Z", NOW)).toBe("Còn 19 giờ");
    expect(remainingLabel("2026-12-23T03:00:00Z", NOW)).toBe("Còn 2 ngày");
    expect(remainingLabel("2026-12-20T03:00:00Z", NOW)).toBeNull();
  });

  it("gộp đánh giá thành một dòng, nhiều lượt trước, bỏ loại không có lượt", () => {
    expect(
      reactionSummary([
        { type: "CREATIVE", count: 4 },
        { type: "FEASIBLE", count: 6 },
        { type: "IMPACTFUL", count: 0 },
        { type: "NEEDS_WORK", count: 1 },
      ]),
    ).toBe("Khả thi 6 · Sáng tạo 4 · Cần cải thiện 1");
    expect(reactionSummary([{ type: "CREATIVE", count: 0 }])).toBe("");
  });

  it("chỉ hai bên của góp ý được gửi kết nối", () => {
    const post = { alias: "Rái cá", myAlias: "Rái cá" };
    expect(connectRole(post, { alias: "Hải âu" })).toBe("poster");
    expect(connectRole(post, { alias: "Rái cá" })).toBeNull();
    const reader = { alias: "Rái cá", myAlias: "Hải âu" };
    expect(connectRole(reader, { alias: "Hải âu" })).toBe("commenter");
    expect(connectRole(reader, { alias: "Sẻ nâu" })).toBeNull();
    expect(connectRole({ alias: "Rái cá", myAlias: null }, { alias: "Sẻ nâu" })).toBeNull();
  });

  it("dựng đường dẫn danh sách có lọc cuộc thi", () => {
    expect(feedPostsUrl({ page: 2, sort: "createdAt,desc", competitionId: null })).toBe(
      "/api/v1/feed/posts?page=2&size=10&sort=createdAt%2Cdesc",
    );
    expect(feedPostsUrl({ page: 1, sort: "createdAt,asc", competitionId: "abc" })).toContain(
      "competitionId=abc",
    );
  });

  it("ghi chữ nút đánh giá theo số đã có trong danh sách", () => {
    expect(reactionButtonLabel(null)).toBe("Xem đánh giá");
    expect(reactionButtonLabel("")).toBe("Chưa có đánh giá");
    expect(reactionButtonLabel("Khả thi 2 · Sáng tạo 1")).toBe("Khả thi 2 · Sáng tạo 1");
  });
});
