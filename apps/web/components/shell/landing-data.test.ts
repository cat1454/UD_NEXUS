import { afterEach, expect, it, vi } from "vitest";

import { formatDropSession } from "./open-competitions-marquee";
import {
  LANDING_MOCKS,
  loadPublicStats,
  loadRecentResults,
  parseResults,
  parseStats,
} from "./public-landing-data";
import { currentSection } from "./section-menu";

afterEach(() => vi.unstubAllGlobals());

it("không bật cờ mẫu: API chưa có (404) thì hai mục ẩn, không hiện số mẫu", async () => {
  expect(LANDING_MOCKS).toBe(false);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(new Response("{}", { status: 404 }))),
  );
  expect(await loadPublicStats()).toBeNull();
  expect(await loadRecentResults()).toBeNull();
});

it("có API thật thì dùng số của API", async () => {
  const stats = { openCompetitions: 3, teams: 40, students: 150, universities: 9 };
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json({ data: stats }))),
  );
  expect(await loadPublicStats()).toEqual({ source: "api", data: stats });
});

it("số liệu sai hình dạng thì bỏ", () => {
  expect(parseStats({ openCompetitions: 1, teams: -1, students: 2, universities: 9 })).toBeNull();
  expect(parseStats({ openCompetitions: 1, teams: 2 })).toBeNull();
  expect(parseStats(null)).toBeNull();
});

it("kết quả: giữ mức giải, bỏ mọi trường lạ như điểm", () => {
  const parsed = parseResults([
    {
      competition: { slug: "a", title: "A" },
      publishedAt: "2026-12-12T13:00:00Z",
      winners: [
        {
          awardTitle: "Giải nhất",
          medal: "GOLD",
          teamName: "X",
          universities: ["DUT"],
          score: 95.5,
          rank: 1,
        },
      ],
    },
    { competition: { slug: "b" }, winners: [] },
  ]);
  expect(parsed).toEqual([
    {
      competition: { slug: "a", title: "A" },
      publishedAt: "2026-12-12T13:00:00Z",
      winners: [
        {
          awardTitle: "Giải nhất",
          medal: "GOLD",
          teamName: "X",
          logoUrl: null,
          universities: ["DUT"],
        },
      ],
    },
  ]);
  expect(JSON.stringify(parsed)).not.toContain("score");
  expect(JSON.stringify(parsed)).not.toContain("rank");
  expect(
    parseResults([
      {
        competition: { slug: "a", title: "A" },
        publishedAt: "x",
        winners: [{ medal: "GOLD", teamName: "Y" }],
      },
    ]),
  ).toBeNull();
});

it("giờ phiên ghép đội theo giờ Việt Nam", () => {
  expect(formatDropSession("2026-12-22T13:00:00Z")).toBe("20:00 22/12");
  expect(formatDropSession(null)).toBeNull();
  expect(formatDropSession("x")).toBeNull();
});

it("menu các phần: tô phần cuối cùng đã cuộn qua 35% màn hình", () => {
  const tops = [
    ["dang-mo-dang-ky", -900],
    ["chin-truong", -200],
    ["tinh-nang", 250],
    ["hanh-trinh", 900],
  ] as const;
  expect(currentSection(tops, 800)).toBe("tinh-nang");
  expect(currentSection([["dang-mo-dang-ky", 600]], 800)).toBeNull();
});
