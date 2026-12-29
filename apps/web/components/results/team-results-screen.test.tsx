import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { competitionStage } from "@/lib/competition-color";
import type { CompetitionAppearance } from "@/lib/competitions/appearance";

import {
  EMPTY_TEAM_RESULTS_CONTEXT,
  mergeCompetitionMeta,
  parseTeamContext,
  type TeamResult,
  type TeamResultsContext,
} from "./outcome-logic";
import { TeamResultsView } from "./team-results-screen";

const TEAM_ID = "019b1000-0000-7000-8000-000000000503";
const COMP_ID = "019b1000-0000-7000-8000-000000000203";
const ROUND_ID = "019b1000-0000-7000-8000-000000000305";

const defaultAppearance: CompetitionAppearance = {
  themeColor: null,
  logoUrl: null,
  prizeEmblem: "NONE",
  prizeImageUrl: null,
  resultsBackgroundUrl: null,
};

const baseContext = (
  appearance: CompetitionAppearance | null = defaultAppearance,
  isLeader = true,
): TeamResultsContext => ({
  isLeader,
  teamName: "Đội Liên trường Xanh",
  schools: [
    { code: "DUT", name: "Trường Đại học Bách khoa - Đại học Đà Nẵng" },
    { code: "VKU", name: "Trường Đại học Công nghệ Thông tin và Truyền thông Việt - Hàn" },
  ],
  competition: {
    id: COMP_ID,
    slug: "demo-udn-digital-impact-2026",
    title: "UDN Digital Impact 2026",
    bannerUrl: null,
    appearance,
  },
  roundsById: {
    [ROUND_ID]: { name: "Vòng Chung kết", publishedAt: "2026-12-22T06:01:13.574Z" },
  },
});

const awardedResult: TeamResult = {
  resultId: "res-1",
  roundId: ROUND_ID,
  roundName: null,
  outcome: "AWARDED",
  awardTitle: "Giải Nhất",
  medal: "GOLD",
  extraAwards: ["Giải Ý tưởng sáng tạo"],
  councilComment: "Thiết kế gọn, lộ trình triển khai sát thực tế.",
  certificateAvailable: true,
  postChoice: null,
};

const eliminatedResult: TeamResult = {
  resultId: "res-2",
  roundId: ROUND_ID,
  roundName: "Vòng Sơ loại",
  outcome: "ELIMINATED",
  awardTitle: null,
  medal: null,
  extraAwards: [],
  councilComment: "Cần làm rõ mô hình triển khai.",
  certificateAvailable: false,
  postChoice: null,
};

describe("TeamResultsView", () => {
  it("hiện sân khấu theo màu cuộc thi cho đội đạt giải, kèm ngữ cảnh và nút tải chứng nhận", () => {
    const html = renderToStaticMarkup(
      <TeamResultsView
        teamId={TEAM_ID}
        results={[awardedResult]}
        context={baseContext()}
        onChoiceSaved={() => undefined}
      />,
    );
    const { "--stage-accent": accent } = competitionStage(COMP_ID, null) as Record<string, string>;
    expect(html).toContain(`--stage-accent:${accent}`);
    expect(html).toContain("Chúc mừng, đội đạt giải");
    expect(html).toContain("Giải Nhất");
    expect(html).toContain("Đội Liên trường Xanh");
    expect(html).toContain("DUT");
    expect(html).toContain("VKU");
    expect(html).toContain("Vòng Chung kết");
    expect(html).toContain("Giải Ý tưởng sáng tạo");
    expect(html).toContain("Thiết kế gọn, lộ trình triển khai sát thực tế.");
    expect(html).toContain("Tải Chứng nhận thành tích");
    expect(html).toContain(`href="/teams/${TEAM_ID}"`);
    expect(html).toContain('href="/competitions/demo-udn-digital-impact-2026/results"');
    // Mặc định BTC chưa chọn hình giải thưởng hoặc ảnh nền thì không tự sinh.
    expect(html).not.toContain("data-prize-emblem");
    expect(html).not.toContain("data-stage-backdrop");
  });

  it("hiện hình giải thưởng và ảnh nền khi Ban tổ chức đã cấu hình", () => {
    const html = renderToStaticMarkup(
      <TeamResultsView
        teamId={TEAM_ID}
        results={[awardedResult]}
        context={baseContext({
          themeColor: "#0f766e",
          logoUrl: "/api/v1/competitions/demo/appearance/logo?v=1",
          prizeEmblem: "CUP",
          prizeImageUrl: null,
          resultsBackgroundUrl: "/api/v1/competitions/demo/appearance/results-background?v=1",
        })}
        onChoiceSaved={() => undefined}
      />,
    );
    expect(html).toContain('data-prize-emblem="CUP"');
    expect(html).toContain("data-stage-backdrop");
  });

  it("đội dừng bước giữ nền trắng, không chọn sẵn lựa chọn và chặn thành viên thường chọn", () => {
    const leaderHtml = renderToStaticMarkup(
      <TeamResultsView
        teamId={TEAM_ID}
        results={[eliminatedResult]}
        context={baseContext(defaultAppearance, true)}
        onChoiceSaved={() => undefined}
      />,
    );
    expect(leaderHtml).not.toContain("--stage-accent");
    expect(leaderHtml).toContain("Đội không đạt ở vòng này");
    expect(leaderHtml).not.toMatch(/type="radio"[^>]*checked=""/);
    expect(leaderHtml).toContain("Lưu lựa chọn");

    const memberHtml = renderToStaticMarkup(
      <TeamResultsView
        teamId={TEAM_ID}
        results={[eliminatedResult]}
        context={baseContext(defaultAppearance, false)}
        onChoiceSaved={() => undefined}
      />,
    );
    expect(memberHtml).toContain("Chỉ trưởng nhóm được chọn cách lưu hoặc công bố ý tưởng.");
    expect(memberHtml).not.toContain("Lưu lựa chọn");
  });
});

describe("parseTeamContext và mergeCompetitionMeta", () => {
  it("đọc được phản hồi tối giản và phản hồi đầy đủ, khử trùng trường theo mã", () => {
    expect(parseTeamContext(TEAM_ID, { teamId: "khac", myRole: "LEADER" })).toEqual(
      EMPTY_TEAM_RESULTS_CONTEXT,
    );
    expect(parseTeamContext(TEAM_ID, { teamId: TEAM_ID, myRole: "LEADER" })).toEqual({
      ...EMPTY_TEAM_RESULTS_CONTEXT,
      isLeader: true,
    });

    const parsed = parseTeamContext(TEAM_ID, {
      teamId: TEAM_ID,
      name: "  Đội A  ",
      myRole: "MEMBER",
      competition: { id: COMP_ID, slug: "comp-a", title: "Cuộc thi A" },
      members: [
        { university: { code: "DUT", name: "Bách khoa" } },
        { university: { code: "DUT", name: "Bách khoa" } },
        { university: { code: "VKU", name: "CNTT Việt - Hàn" } },
      ],
    });
    expect(parsed.isLeader).toBe(false);
    expect(parsed.teamName).toBe("Đội A");
    expect(parsed.schools).toEqual([
      { code: "DUT", name: "Bách khoa" },
      { code: "VKU", name: "CNTT Việt - Hàn" },
    ]);

    const merged = mergeCompetitionMeta(parsed, {
      bannerUrl: "/api/v1/competitions/comp-a/banner",
      appearance: {
        themeColor: "#1d4ed8",
        logoUrl: null,
        prizeEmblem: "MEDAL",
        prizeImageUrl: null,
        resultsBackgroundUrl: null,
      },
      rounds: [
        {
          id: ROUND_ID,
          name: "Chung kết",
          resultsPublishedAt: "2026-12-22T06:01:13.574Z",
        },
        { id: "r-bad", name: "Vòng lỗi", resultsPublishedAt: "không phải ngày" },
      ],
    });
    expect(merged.competition?.bannerUrl).toBe("/api/v1/competitions/comp-a/banner");
    expect(merged.competition?.appearance?.prizeEmblem).toBe("MEDAL");
    expect(merged.roundsById[ROUND_ID]).toEqual({
      name: "Chung kết",
      publishedAt: "2026-12-22T06:01:13.574Z",
    });
    expect(merged.roundsById["r-bad"]).toEqual({ name: "Vòng lỗi", publishedAt: null });
  });
});
