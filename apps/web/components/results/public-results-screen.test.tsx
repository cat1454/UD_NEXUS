// Kết quả công khai: đội cao nhất đứng đầu trang, đội đồng giải đứng chung, giải khác xếp thành bảng tên.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { competitionStage } from "@/lib/competition-color";
import type { CompetitionAppearance } from "@/lib/competitions/appearance";

import { classifyPublic, resolveMedal, type PublicItem, type PublicResults } from "./outcome-logic";
import { PublishedResults } from "./public-results-screen";

const item = (teamName: string, medal: PublicItem["medal"], awardTitle: string): PublicItem => ({
  teamName,
  medal,
  awardTitle,
  schools: [{ code: "DUT", name: "Trường ĐH Bách khoa" }],
  outcome: "AWARDED",
  summary: null,
  photoUrl: null,
  productLinks: [],
});

const results = (
  awarded: PublicItem[],
  appearance: CompetitionAppearance | null = null,
): PublicResults => ({
  appearance,
  competitionKey: "c-1",
  competitionSlug: "c-1",
  bannerUrl: null,
  competitionName: "Hackathon Xanh",
  roundName: "Chung kết",
  publishedAt: null,
  awarded,
  advanced: [],
});

describe("PublishedResults", () => {
  it("đội đồng giải cao nhất cùng đứng đầu, rồi tới hạng sau và giải khác", () => {
    const html = renderToStaticMarkup(
      <PublishedResults
        data={results([
          item("Đội Ba", "BRONZE", "Giải Ba"),
          item("Đội Nhất A", "GOLD", "Giải Nhất"),
          item("Đội Nhất B", "GOLD", "Giải Nhất"),
          item("Đội Khuyến khích", null, "Giải Khuyến khích"),
        ])}
      />,
    );
    // Ban tổ chức chưa chọn hình giải thưởng thì trang chỉ dùng chữ.
    expect(html).not.toContain("data-prize-emblem");
    const order = ["Đội Nhất A", "Đội Nhất B", "Đội Ba", "Đội Khuyến khích"].map((name) =>
      html.indexOf(name),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).toContain("Các giải khác");
  });

  it("đội có ảnh thì ảnh kèm mô tả, đội chưa có ảnh vẫn hiện bằng chữ", () => {
    const withPhoto = (base: PublicItem, id: string): PublicItem => ({
      ...base,
      photoUrl: `/api/v1/competitions/c-1/results/${id}/photo?v=1`,
    });
    const html = renderToStaticMarkup(
      <PublishedResults
        data={results([
          withPhoto(item("Đội Nhất", "GOLD", "Giải Nhất"), "1"),
          withPhoto(item("Đội Nhì", "SILVER", "Giải Nhì"), "2"),
          item("Đội Ba", "BRONZE", "Giải Ba"),
          withPhoto(item("Đội Xanh", null, "Giải Khuyến khích"), "4"),
          item("Đội Đỏ", null, "Giải Khuyến khích"),
        ])}
      />,
    );
    expect(html.match(/alt="Ảnh tập thể [^"]+"/g)).toEqual([
      'alt="Ảnh tập thể Đội Nhất"',
      'alt="Ảnh tập thể Đội Nhì"',
      'alt="Ảnh tập thể Đội Xanh"',
    ]);
    for (const name of ["Đội Ba", "Đội Đỏ"]) expect(html).toContain(name);
  });

  it("hạng trên chưa có ảnh vẫn có khung cùng cỡ, tên giải đứng trước khung", () => {
    const third = item("Đội Ba", "BRONZE", "Giải Ba");
    const html = renderToStaticMarkup(
      <PublishedResults
        data={results([
          item("Đội Nhất", "GOLD", "Giải Nhất"),
          item("Đội Nhì", "SILVER", "Giải Nhì"),
          { ...third, photoUrl: "/api/v1/competitions/c-1/results/3/photo?v=1" },
        ])}
      />,
    );
    const order = [
      "Giải Nhì",
      'data-rank-frame="SILVER"',
      "Đội Nhì",
      "Giải Ba",
      "Ảnh tập thể Đội Ba",
    ].map((part) => html.indexOf(part));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).not.toContain('data-rank-frame="BRONZE"');
  });

  it("đội đã có hạng vẫn hiện thêm giải phụ, tên giải phụ không thành huy chương", () => {
    const outcome = classifyPublic(200, {
      competition: {
        id: "01940000-0000-7000-8000-000000000001",
        slug: "c-1",
        title: "Hackathon Xanh",
      },
      round: { id: "01940000-0000-7000-8000-000000000002", seq: 1, name: "Chung kết" },
      teams: [],
      extraAwards: [{ teamName: "Đội Nhất", schools: [], title: "Giải Nhất bình chọn" }],
    });
    if (outcome.kind !== "published") throw new Error(outcome.kind);
    const [extra] = outcome.data.awarded;
    expect(extra).toMatchObject({ teamName: "Đội Nhất", awardTitle: "Giải Nhất bình chọn" });
    const html = renderToStaticMarkup(<PublishedResults data={outcome.data} />);
    expect(html).toContain("Giải Nhất bình chọn");
    expect(extra?.medal).toBeNull();
  });

  it("dùng màu, logo và hình giải thưởng Ban tổ chức chọn", () => {
    const appearance: CompetitionAppearance = {
      themeColor: "#f6ce2e",
      logoUrl: "/api/v1/competitions/c-1/appearance/logo?v=1",
      prizeEmblem: "CUP",
      prizeImageUrl: null,
      resultsBackgroundUrl: null,
    };
    const awarded = [item("Đội Nhất", "GOLD", "Giải Nhất"), item("Đội Nhì", "SILVER", "Giải Nhì")];
    const html = renderToStaticMarkup(<PublishedResults data={results(awarded, appearance)} />);
    const { "--stage-accent": accent } = competitionStage("", "#f6ce2e") as Record<string, string>;
    expect(html).toContain(`--stage-accent:${accent}`);
    expect(html).toContain(appearance.logoUrl);
    expect(html.match(/data-prize-emblem="CUP"/g)).toHaveLength(2);

    expect(html).not.toContain("data-stage-backdrop");
    const resultsBackgroundUrl = "/api/v1/competitions/c-1/appearance/results-background?v=1";
    expect(
      renderToStaticMarkup(
        <PublishedResults data={results(awarded, { ...appearance, resultsBackgroundUrl })} />,
      ),
    ).toContain(resultsBackgroundUrl);

    const prizeImageUrl = "/api/v1/competitions/c-1/appearance/prize-image?v=1";
    const withImage = renderToStaticMarkup(
      <PublishedResults data={results(awarded, { ...appearance, prizeImageUrl })} />,
    );
    expect(withImage).toContain(prizeImageUrl);
    expect(withImage).not.toContain('data-prize-emblem="CUP"');
  });

  it("không giải nào gắn hạng thì xếp thành bảng tên, không dựng huy chương", () => {
    const html = renderToStaticMarkup(
      <PublishedResults data={results([item("Đội Xanh", null, "Giải Ý tưởng")])} />,
    );
    expect(html).toContain("Đội Xanh");
    expect(html).not.toContain("data-medal");
  });
});

describe("hạng huy chương", () => {
  it("ưu tiên hạng Ban tổ chức gắn, thiếu thì suy từ tên giải", () => {
    expect(resolveMedal({ medal: "SILVER", awardTitle: "Giải Nhất" })).toBe("SILVER");
    expect(resolveMedal({ medal: null, awardTitle: "Giải Quán quân" })).toBe("GOLD");
    expect(resolveMedal({ medal: null, awardTitle: "Giải Triển vọng" })).toBeNull();
  });

  it("giá trị huy chương lạ từ API không làm hỏng trang", () => {
    const state = classifyPublic(200, {
      competition: { slug: "a", title: "A" },
      round: { id: "r", seq: 1, name: "Chung kết" },
      teams: [{ teamName: "Đội Lạ", outcome: "AWARDED", awardTitle: "Giải Ba", medal: "PLATINUM" }],
    });
    expect(state.kind === "published" && state.data.awarded[0]?.medal).toBe("BRONZE");
  });
});
