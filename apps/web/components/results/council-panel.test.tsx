import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  actorLabel,
  appendSuggestion,
  councilSteps,
  formatCouncilTime,
  formatRank,
  formatScore,
  roundLabel,
  summarizeCouncil,
  type CouncilData,
} from "./council-model";
import { CouncilHistory } from "./council-panel";
import { ApprovalSummary, CouncilReviewView, ReviewSummary } from "./council-review";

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

  it("gọi tên loại vòng", () => {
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
    ).toBe("Trưởng Ban giám khảo");
    expect(
      actorLabel({ action: "COUNCIL_SUBMIT", at: "", reason: null, actorId: TEAM_A }, data),
    ).toBe("Ban tổ chức");
    expect(actorLabel({ action: "OTHER", at: "", reason: null, actorId: null }, data)).toBe(
      "Thành viên Hội đồng chấm",
    );
    expect(formatCouncilTime("2026-12-20T10:00:00.000Z")).toBe("17:00, 20/12");
  });
});

describe("summarizeCouncil", () => {
  it("đếm đội theo kết quả, đội thiếu điểm và đội đồng hạng", () => {
    expect(
      summarizeCouncil([
        { outcome: "AWARDED", score: 9, rank: 1 },
        { outcome: "AWARDED", score: 8.2, rank: 3 },
        { outcome: "ADVANCED", score: 8.2, rank: 3 },
        { outcome: "ELIMINATED", score: null, rank: null },
      ]),
    ).toEqual({ teams: 4, awarded: 2, advanced: 1, eliminated: 1, missingScore: 1, tied: 2 });
    expect(summarizeCouncil([])).toMatchObject({ teams: 0, tied: 0 });
  });

  it("chèn câu gợi ý vào lý do, mỗi câu một dòng và không vượt giới hạn", () => {
    expect(appendSuggestion("", "Cần xem lại.", 100)).toBe("Cần xem lại.");
    expect(appendSuggestion("Điểm lệch.  ", "Cần xem lại.", 100)).toBe("Điểm lệch.\nCần xem lại.");
    expect(appendSuggestion("abc", "defgh", 6)).toBe("abc\nde");
  });

  it("tóm tắt trong hộp xác nhận nêu số đội và cảnh báo đội thiếu điểm", () => {
    const html = renderToStaticMarkup(
      <ApprovalSummary
        counts={{ teams: 2, awarded: 1, advanced: 0, eliminated: 1, missingScore: 1, tied: 0 }}
      />,
    );
    expect(html).toContain("Bạn đang xác nhận bảng xếp hạng 2 đội");
    expect(html).toContain("1 đội đạt giải · 1 đội dừng ở vòng này");
    expect(html).toContain("Còn 1 đội chưa có điểm trung bình.");
  });

  it("tóm tắt đầu trang ẩn nhóm bằng 0 và báo đồng hạng", () => {
    const html = renderToStaticMarkup(
      <ReviewSummary
        counts={{ teams: 3, awarded: 3, advanced: 0, eliminated: 0, missingScore: 0, tied: 2 }}
      />,
    );
    expect(html).toContain("Đội trong bảng");
    expect(html).toContain("Đạt giải");
    expect(html).not.toContain("Đi tiếp");
    expect(html).toContain("2 đội đồng hạng");
  });
});

describe("CouncilReviewView", () => {
  it("hiện khung tải có nhãn và tiêu đề trang", () => {
    const html = renderToStaticMarkup(<CouncilReviewView result={null} />);
    expect(html).toContain("Xét duyệt kết quả vòng");
    expect(html).toContain("Đang tải dự thảo kết quả");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("motion-reduce:animate-none");
  });

  it("vẽ bảng xếp hạng có cột, không in null, có bước hiện tại và thanh thao tác", () => {
    const html = renderToStaticMarkup(
      <CouncilReviewView
        result={{ kind: "ok", data: council() }}
        onSend={() => Promise.resolve(null)}
      />,
    );
    for (const header of [
      "Hạng",
      "Đội",
      "Điểm trung bình",
      "Kết quả vòng",
      "Danh hiệu",
      "Ghi chú",
    ]) {
      expect(html).toContain(`>${header}</th>`);
    }
    expect(html).not.toContain("null");
    expect(html).not.toContain("Phiên bản");
    expect(html).toContain("8,74");
    expect(html).toContain("Giải Nhất");
    expect(html).toContain("Đạt giải");
    expect(html).toContain("/10");
    expect(html).toContain("Vòng chung kết");
    expect(html).toContain('aria-current="step"');
    expect(html).toContain("Giải trình nội bộ của Ban tổ chức");
    expect(html).toContain("<details");
    expect(html).toContain("Trả lại Ban tổ chức");
    expect(html).toContain("Xác nhận kết quả");
    expect(html).toContain("sticky");
    expect(html).not.toContain("Xóa lý do trả lại");
  });

  it("nêu tên cuộc thi và vòng ở đầu trang và trong hộp xác nhận", () => {
    const context = { competitionTitle: "Hackathon Xanh", roundLabel: "Vòng 2: Chung kết" };
    const page = renderToStaticMarkup(
      <CouncilReviewView result={{ kind: "ok", data: council() }} context={context} />,
    );
    const summary = renderToStaticMarkup(
      <ApprovalSummary counts={summarizeCouncil(council().rows)} context={context} />,
    );
    for (const html of [page, summary]) {
      expect(html).toContain("Hackathon Xanh · Vòng 2: Chung kết");
    }
  });

  it("theo quy ước: một nút đen quyết định, trả lại viền đỏ, huy hiệu có biểu tượng, không chữ 12 px", () => {
    const html = renderToStaticMarkup(
      <CouncilReviewView
        result={{ kind: "ok", data: council() }}
        onSend={() => Promise.resolve(null)}
      />,
    );
    expect(html.match(/bg-cta text-white/g)).toHaveLength(1);
    expect(html).toContain("border-danger bg-surface text-danger");
    // Thanh thao tác chỉ dính đáy từ md; trên điện thoại nằm cuối nội dung để không che mục gập.
    expect(html).toContain("md:sticky md:bottom-0");
    expect(html).not.toContain("3.3125rem");
    expect(html).toContain('data-status="ACCEPTED"');
    expect(html).toContain('data-status="ELIMINATED"');
    expect(html).toContain("Chưa có điểm");
    // 12 px chỉ dành cho nhãn huy hiệu (StatusBadge có data-tone).
    expect(
      html.replace(/<span data-status="[^"]*" data-tone="[^"]*" class="[^"]*"/g, ""),
    ).not.toContain("text-xs");
    expect(html).not.toContain("rounded-lg border border-border bg-surface");
    expect(html).toContain("Tóm tắt dự thảo");
    expect(html).toContain("1 đội chưa có điểm trung bình");
    expect(html).toContain('href="/judge/assignments"');
  });

  it("có mục lịch sử gập lại khi dự thảo đã có thao tác", () => {
    const html = renderToStaticMarkup(
      <CouncilReviewView
        result={{
          kind: "ok",
          data: council({
            history: [
              {
                action: "COUNCIL_SUBMIT",
                at: "2026-12-20T10:00:00.000Z",
                reason: null,
                actorId: null,
              },
            ],
          }),
        }}
        onSend={() => Promise.resolve(null)}
      />,
    );
    expect(html).toContain("Lịch sử xét duyệt");
    expect(html).toContain("17:00, 20/12");
  });

  it("không có thanh thao tác khi dự thảo không chờ duyệt", () => {
    const html = renderToStaticMarkup(
      <CouncilReviewView
        result={{ kind: "ok", data: council({ state: "APPROVED" }) }}
        onSend={() => Promise.resolve(null)}
      />,
    );
    expect(html).not.toContain("Trả lại Ban tổ chức");
  });

  it("báo thành công bằng thẻ ui-pop", () => {
    const html = renderToStaticMarkup(
      <CouncilReviewView result={{ kind: "ok", data: council() }} done="APPROVE" />,
    );
    expect(html).toContain("ui-pop");
    expect(html).toContain("Đã xác nhận kết quả");
    expect(html).toContain('tabindex="-1"');
    expect(html).not.toContain("Trả lại Ban tổ chức");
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
    expect(html).toContain("Gửi duyệt");
    expect(html).toContain("Ban tổ chức");
    expect(html).not.toContain(TEAM_A);
  });
});
