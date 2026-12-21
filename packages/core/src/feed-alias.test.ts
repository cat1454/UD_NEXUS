import { describe, expect, it } from "vitest";

import { FEED_ALIAS_POOL, pickFeedAlias } from "./feed-alias";

const first = () => 0;

describe("FEED_ALIAS_POOL", () => {
  it("chỉ gồm hai từ tiếng Việt, không có chuỗi hex hay chữ số", () => {
    for (const alias of FEED_ALIAS_POOL) {
      expect(alias).toMatch(/^\p{Lu}\p{Ll}* \p{Lu}\p{Ll}*$/u);
      expect(alias).not.toMatch(/\d/);
    }
  });

  it("không trùng, không lặp từ và vừa cột alias VARCHAR(40)", () => {
    expect(new Set(FEED_ALIAS_POOL).size).toBe(FEED_ALIAS_POOL.length);
    for (const alias of FEED_ALIAS_POOL) {
      const [noun, trait] = alias.split(" ");
      expect(noun).not.toBe(trait);
      expect(alias.length).toBeLessThanOrEqual(40);
    }
  });
});

describe("pickFeedAlias", () => {
  it("trả bí danh gốc ở vị trí bốc được khi chưa ai dùng", () => {
    expect(pickFeedAlias(new Set(), () => 5)).toBe(FEED_ALIAS_POOL[5]);
  });

  it("dò sang bí danh kế tiếp khi bí danh bốc được đã có người dùng trong bài", () => {
    const taken = new Set([FEED_ALIAS_POOL[0]!, FEED_ALIAS_POOL[1]!]);

    expect(pickFeedAlias(taken, first)).toBe(FEED_ALIAS_POOL[2]);
  });

  it("dò vòng về đầu kho khi bốc ở cuối", () => {
    const last = FEED_ALIAS_POOL.length - 1;
    const taken = new Set([FEED_ALIAS_POOL[last]!]);

    expect(pickFeedAlias(taken, () => last)).toBe(FEED_ALIAS_POOL[0]);
  });

  it("thêm số thứ tự khi cả kho đã dùng hết", () => {
    const taken = new Set([...FEED_ALIAS_POOL, `${FEED_ALIAS_POOL[3]} 2`]);

    expect(pickFeedAlias(taken, () => 3)).toBe(`${FEED_ALIAS_POOL[3]} 3`);
  });

  it("không bao giờ trả bí danh đã có trong bài", () => {
    const taken = new Set<string>();
    for (let i = 0; i < FEED_ALIAS_POOL.length + 5; i += 1) {
      const alias = pickFeedAlias(taken, () => 7);
      expect(taken.has(alias)).toBe(false);
      taken.add(alias);
    }
  });

  it("báo lỗi khi nguồn ngẫu nhiên trả giá trị ngoài khoảng", () => {
    expect(() => pickFeedAlias(new Set(), () => FEED_ALIAS_POOL.length)).toThrow(RangeError);
    expect(() => pickFeedAlias(new Set(), () => -1)).toThrow(RangeError);
    expect(() => pickFeedAlias(new Set(), () => 1.5)).toThrow(RangeError);
  });
});
