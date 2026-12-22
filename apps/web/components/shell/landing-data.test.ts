import { afterEach, expect, it, vi } from "vitest";

import { hasEnoughStats, MIN_STUDENTS_FOR_STATS } from "./landing-stats";
import { formatDropSession } from "./open-competitions-marquee";
import { parseResults, parseStats } from "./public-landing-data";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function landing(flag?: string) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_LANDING_MOCKS", flag);
  return import("./public-landing-data");
}

it("chỉ dùng mẫu khi bật đúng cờ và không gọi API", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const api = await landing("true");
  expect((await api.loadPublicStats())?.source).toBe("mock");
  expect((await api.loadRecentResults())?.source).toBe("mock");
  expect(fetch).not.toHaveBeenCalled();
});

it.each([undefined, "false", "TRUE", "1"])("cờ %s và API 404 thì ẩn hai mục", async (flag) => {
  const { LANDING_MOCKS, loadPublicStats, loadRecentResults } = await landing(flag);
  expect(LANDING_MOCKS).toBe(false);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(new Response("{}", { status: 404 }))),
  );
  expect(await loadPublicStats()).toBeNull();
  expect(await loadRecentResults()).toBeNull();
});

it("có API thật thì dùng số của API", async () => {
  const { loadPublicStats } = await landing();
  const stats = { openCompetitions: 3, teams: 40, students: 150, universities: 9 };
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json({ data: stats }))),
  );
  expect(await loadPublicStats()).toEqual({ source: "api", data: stats });
});

it("số liệu chỉ hiện khi đủ số sinh viên tối thiểu", () => {
  const stats = { openCompetitions: 4, teams: 7, students: 8, universities: 4 };
  expect(hasEnoughStats(stats)).toBe(false);
  expect(hasEnoughStats({ ...stats, students: MIN_STUDENTS_FOR_STATS - 1 })).toBe(false);
  expect(hasEnoughStats({ ...stats, students: MIN_STUDENTS_FOR_STATS })).toBe(true);
});

it("số liệu sai hình dạng thì bỏ", () => {
  expect(parseStats({ openCompetitions: 1, teams: -1, students: 2, universities: 9 })).toBeNull();
  expect(parseStats({ openCompetitions: 1, teams: 2 })).toBeNull();
  expect(parseStats({ openCompetitions: 1, teams: 1.5, students: 2, universities: 9 })).toBeNull();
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
