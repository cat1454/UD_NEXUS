import { describe, expect, it } from "vitest";

import {
  aliasInitials,
  connectRole,
  feedPostsUrl,
  reactionSummary,
  reactionToggleLabel,
  reinsertPost,
  SUBMISSION_STATE_LABELS,
  submissionHref,
  relativeTime,
  remainingLabel,
  shortFilterList,
  withSelectedCompetition,
} from "./feed-model";

const NOW = Date.parse("2026-12-21T02:00:00Z");

describe("feed-model", () => {
  it("nút mở đánh giá luôn có chữ, kể cả khi bài chưa có lượt nào", () => {
    expect(reactionToggleLabel(null)).toBe("Xem đánh giá");
    expect(reactionToggleLabel("")).toBe("Chưa có đánh giá");
    expect(reactionToggleLabel("Khả thi 6")).toBe("Khả thi 6");
  });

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
});

describe("reinsertPost", () => {
  const a = { postId: "a" };
  const b = { postId: "b" };
  const c = { postId: "c" };

  it("trả bài về đúng vị trí cũ khi hoàn tác ẩn", () => {
    expect(reinsertPost([a, c], b, 1)).toEqual([a, b, c]);
  });

  it("chèn cuối khi danh sách đã ngắn hơn vị trí cũ", () => {
    expect(reinsertPost([a], c, 5)).toEqual([a, c]);
  });

  it("không thêm lần hai khi bài đã có trong danh sách", () => {
    const posts = [a, b];
    expect(reinsertPost(posts, b, 0)).toBe(posts);
  });
});

describe("hạn nộp bài của đội (#368)", () => {
  it("dẫn tới trang nộp bài đúng đội và vòng", () => {
    expect(submissionHref({ teamId: "t1", roundId: "r2" })).toBe("/teams/t1/submissions/r2");
  });

  it("có nhãn tiếng Việt cho mọi trạng thái bài", () => {
    expect(Object.values(SUBMISSION_STATE_LABELS)).toEqual([
      "Chưa nộp",
      "Bản nháp",
      "Đã nộp",
      "Cần sửa đường dẫn",
    ]);
  });
});

describe("bộ lọc cuộc thi", () => {
  const options = Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, title: `Cuộc thi ${i}` }));

  it("rút gọn còn 5 mục nhưng luôn giữ mục đang chọn", () => {
    expect(shortFilterList(options, null).map((o) => o.id)).toEqual(["c0", "c1", "c2", "c3", "c4"]);
    expect(shortFilterList(options, "c7").map((o) => o.id)).toEqual([
      "c0",
      "c1",
      "c2",
      "c3",
      "c4",
      "c7",
    ]);
  });

  it("đang lọc theo cuộc thi đã đóng thì vẫn có một mục thể hiện lựa chọn", () => {
    expect(withSelectedCompetition(options, "c2")).toBe(options);
    expect(withSelectedCompetition(options, "x")[0]).toEqual({
      id: "x",
      title: "Cuộc thi đang lọc",
    });
  });
});
