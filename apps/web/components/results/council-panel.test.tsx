import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  actorLabel,
  councilSteps,
  formatCouncilTime,
  formatRank,
  formatScore,
  outcomeLabel,
  roundLabel,
  type CouncilData,
} from "./council-model";
import { CouncilHistory } from "./council-panel";
import { CouncilReviewView } from "./council-review";

const TEAM_A = "11111111-1111-4111-8111-111111111111";
const TEAM_B = "22222222-2222-4222-8222-222222222222";
const CHAIR = "33333333-3333-4333-8333-333333333333";

function council(overrides: Partial<CouncilData> = {}): CouncilData {
  return {
    state: "PENDING_APPROVAL",
    version: 3,
    chairId: CHAIR,
    final: true,
    reason: "EduBridge và Sông Hàn Labs bằng điểm ở mọi tiêu chí.",
    returnReason: null,
    scheduledAt: null,
    publishedAt: null,
    valid: false,
    candidates: [],
    history: [],
    rows: [
      {
        teamId: TEAM_A,
        name: "NeoTech",
        rank: 1,
        score: 8.74,
        outcome: "AWARDED",
        awardTitle: "Giải Nhất",
        tieBreakNote: null,
        publicSummary: "Sản phẩm hoàn thiện",
        councilComment: "Trình bày tốt",
      },
      {
        teamId: TEAM_B,
        name: "Đội thiếu điểm",
        rank: null,
        score: null,
        outcome: "ELIMINATED",
        awardTitle: null,
        tieBreakNote: null,
        publicSummary: null,
        councilComment: null,
      },
    ],
    ...overrides,
  };
}

describe("council-model", () => {
  it("ghi điểm bằng dấu phẩy thập phân và dùng — khi thiếu", () => {
    expect(formatScore(8.74)).toBe("8,74");
    expect(formatScore(87.5)).toBe("87,50");
    expect(formatScore(null)).toBe("—");
    expect(formatRank(null, [])).toBe("—");
    expect(formatRank(3, [{ rank: 3 }, { rank: 3 }, { rank: 1 }])).toBe("3=");
    expect(formatRank(1, [{ rank: 3 }, { rank: 1 }])).toBe("1");
  });

  it("ưu tiên tên giải, rồi tới nhãn kết quả", () => {
    expect(outcomeLabel({ awardTitle: "Giải Ba", outcome: "AWARDED" })).toBe("Giải Ba");
    expect(outcomeLabel({ awardTitle: null, outcome: "ADVANCED" })).toBe("Đi tiếp");
    expect(roundLabel(true)).toContain("Vòng chung kết");
    expect(roundLabel(false)).toContain("Vòng trung gian");
  });

  it("đánh dấu bước hiện tại theo trạng thái dự thảo", () => {
    const status = (state: CouncilData["state"], published = false) =>
      councilSteps(state, published).map((step) => step.status);
    expect(status("DRAFT")).toEqual(["current", "upcoming", "upcoming"]);
    expect(status("RETURNED")).toEqual(["current", "upcoming", "upcoming"]);
    expect(status("PENDING_APPROVAL")).toEqual(["done", "current", "upcoming"]);
    expect(status("APPROVED")).toEqual(["done", "done", "current"]);
    expect(status("APPROVED", true)).toEqual(["done", "done", "done"]);
  });

  it("không bao giờ in mã người thao tác", () => {
    const data = { candidates: [{ id: CHAIR, name: "TS. Trần Minh" }] };
    expect(
      actorLabel({ action: "COUNCIL_APPROVE", at: "", reason: null, actorId: CHAIR }, data),
    ).toBe("TS. Trần Minh");
    expect(
      actorLabel({ action: "COUNCIL_RETURN", at: "", reason: null, actorId: TEAM_A }, data),
    ).toBe("Trưởng BGK");
    expect(
      actorLabel({ action: "COUNCIL_SUBMIT", at: "", reason: null, actorId: TEAM_A }, data),
    ).toBe("Ban tổ chức");
    expect(actorLabel({ action: "OTHER", at: "", reason: null, actorId: null }, data)).toBe(
      "Thành viên hội đồng",
    );
    expect(formatCouncilTime("2026-12-20T10:00:00.000Z")).toBe("17:00, 20/12");
  });
});

describe("CouncilReviewView", () => {
  it("hiện khung tải có nhãn và tiêu đề trang", () => {
    const html = renderToStaticMarkup(<CouncilReviewView result={null} />);
    expect(html).toContain("Xét duyệt kết quả vòng");
    expect(html).toContain("Đang tải dự thảo kết quả");
  });

  it("vẽ bảng xếp hạng có cột, không in null, có bước hiện tại và thanh thao tác", () => {
    const html = renderToStaticMarkup(
      <CouncilReviewView
        result={{ kind: "ok", data: council() }}
        onSend={() => Promise.resolve(null)}
      />,
    );
    for (const header of ["Hạng", "Đội", "Điểm TB", "Kết quả", "Ghi chú"]) {
      expect(html).toContain(`>${header}</th>`);
    }
    expect(html).not.toContain("null");
    expect(html).not.toContain("Phiên bản");
    expect(html).toContain("8,74");
    expect(html).toContain("Giải Nhất");
    expect(html).toContain("Vòng chung kết");
    expect(html).toContain('aria-current="step"');
    expect(html).toContain("Giải trình nội bộ của Ban tổ chức");
    expect(html).toContain("<details");
    expect(html).toContain("Trả lại BTC");
    expect(html).toContain("Xác nhận kết quả");
    expect(html).toContain("sticky");
    expect(html).not.toContain("Xóa lý do trả lại");
  });

  it("không có thanh thao tác khi dự thảo không chờ duyệt", () => {
    const html = renderToStaticMarkup(
      <CouncilReviewView
        result={{ kind: "ok", data: council({ state: "APPROVED" }) }}
        onSend={() => Promise.resolve(null)}
      />,
    );
    expect(html).not.toContain("Trả lại BTC");
  });

  it("báo thành công bằng thẻ ui-pop", () => {
    const html = renderToStaticMarkup(
      <CouncilReviewView result={{ kind: "ok", data: council() }} done="APPROVE" />,
    );
    expect(html).toContain("ui-pop");
    expect(html).toContain("Đã xác nhận kết quả");
    expect(html).not.toContain("Trả lại BTC");
  });

  it("người không phải Trưởng BGK thấy lời giải thích dễ hiểu", () => {
    const html = renderToStaticMarkup(<CouncilReviewView result={{ kind: "forbidden" }} />);
    expect(html).toContain("Chỉ Trưởng Ban giám khảo");
    expect(html).toContain('href="/judge/assignments"');
  });
});

describe("CouncilHistory", () => {
  it("ghi vai trò thay cho mã người thao tác", () => {
    const html = renderToStaticMarkup(
      <CouncilHistory
        data={council({
          history: [
            {
              action: "COUNCIL_SUBMIT",
              at: "2026-12-20T10:00:00.000Z",
              reason: null,
              actorId: TEAM_A,
            },
          ],
        })}
      />,
    );
    expect(html).toContain("Trình duyệt");
    expect(html).toContain("Ban tổ chức");
    expect(html).not.toContain(TEAM_A);
  });
});
