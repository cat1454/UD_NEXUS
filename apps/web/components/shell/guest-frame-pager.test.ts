import { expect, it } from "vitest";

import { nextStop, settleStop } from "./guest-frame-pager";

// Màn hình 800, thanh trên 69 (số ví dụ): mỗi khung cao 731, khung đầu bắt đầu ở 107.
const view = { height: 800, header: 69, max: 2400 };
const frames = [
  { top: 107, bottom: 800 },
  { top: 800, bottom: 1531 },
  { top: 1531, bottom: 2262 },
];

it("lướt xuống sang khung kế, hết khung thì tới chân trang rồi dừng", () => {
  expect(nextStop(frames, 1, 0, view)).toBe(731);
  expect(nextStop(frames, 1, 731, view)).toBe(1462);
  expect(nextStop(frames, 1, 1462, view)).toBe(2400);
  expect(nextStop(frames, 1, 2400, view)).toBeNull();
});

it("lướt lên về khung trước; đang lưng chừng thì về đầu khung hiện tại", () => {
  expect(nextStop(frames, -1, 2400, view)).toBe(1462);
  expect(nextStop(frames, -1, 731, view)).toBe(0);
  expect(nextStop(frames, -1, 900, view)).toBe(731);
  expect(nextStop(frames, -1, 0, view)).toBeNull();
});

it("khung cao hơn màn hình thì để trình duyệt cuộn hết nội dung rồi mới chuyển", () => {
  const tall = [frames[0]!, { top: 800, bottom: 2000 }, { top: 2000, bottom: 2731 }];
  const long = { ...view, max: 2900 };
  expect(nextStop(tall, 1, 731, long)).toBeNull();
  expect(nextStop(tall, 1, 1200, long)).toBe(1931);
  expect(nextStop(tall, -1, 1000, long)).toBeNull();
});

it("không có khung nào thì không can thiệp", () => {
  expect(nextStop([], 1, 0, view)).toBeNull();
});

it("lướt nhẹ rồi dừng thì trượt nốt sang khung kế, không kéo ngược", () => {
  expect(settleStop(frames, 0, 100, view)).toBe(731);
  expect(settleStop(frames, 731, 600, view)).toBe(0);
  expect(settleStop(frames, 700, 1090, view)).toBeNull();
  expect(settleStop(frames, 731, 731, view)).toBeNull();
});

it("cuộn dài thì đứng yên tại chỗ, chỉ trượt nốt khi đã sát một khung", () => {
  expect(settleStop(frames, 0, 1100, view)).toBeNull();
  expect(settleStop(frames, 0, 1400, view)).toBe(1462);
  expect(settleStop(frames, 0, 1500, view)).toBe(1462);
});
