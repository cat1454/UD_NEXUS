import { describe, expect, it } from "vitest";

import {
  assertPublishRequirements,
  missingPublishRequirements,
  type PublishConfiguration,
} from "./publish-requirements";

const valid: PublishConfiguration = {
  roundCount: 1,
  criterionCount: 3,
  minTeamSize: 3,
  maxTeamSize: 5,
  minUniversities: 2,
  dropPrompt: "Đề bài",
  scheduledSessionCount: 1,
  hasRulesFile: true,
};

describe("điều kiện phát hành cuộc thi (API-85)", () => {
  it("đủ cấu hình thì không thiếu gì", () => {
    expect(missingPublishRequirements(valid)).toEqual([]);
    expect(() => assertPublishRequirements(valid)).not.toThrow();
  });

  it.each<[Partial<PublishConfiguration>, string]>([
    [{ roundCount: 0 }, "ít nhất một vòng thi"],
    [{ criterionCount: 2 }, "từ 3 đến 5 tiêu chí chấm (đang có 2)"],
    [{ criterionCount: 6 }, "từ 3 đến 5 tiêu chí chấm (đang có 6)"],
    [{ minTeamSize: 6 }, "quy mô đội hợp lệ"],
    [{ minUniversities: 6 }, "số trường tối thiểu từ 1 đến quy mô đội tối đa"],
    [{ dropPrompt: "  " }, "đề bài tình huống của Phiên ghép đội"],
    [{ dropPrompt: null }, "đề bài tình huống của Phiên ghép đội"],
    [{ scheduledSessionCount: 0 }, "ít nhất một Phiên ghép đội chính trước hạn nộp bài vòng 1"],
    [{ hasRulesFile: false }, "tệp PDF thể lệ"],
  ])("%j chỉ báo đúng mục thiếu", (change, label) => {
    expect(missingPublishRequirements({ ...valid, ...change })).toEqual([label]);
  });

  it("nêu mọi mục thiếu trong gợi ý của lỗi 409", () => {
    expect(() =>
      assertPublishRequirements({ ...valid, roundCount: 0, scheduledSessionCount: 0 }),
    ).toThrowError(
      expect.objectContaining({
        statusCode: 409,
        errorCode: "CONFLICT",
        hint: "Còn thiếu: ít nhất một vòng thi; ít nhất một Phiên ghép đội chính trước hạn nộp bài vòng 1.",
      }),
    );
  });
});
