import { useEffect, useState } from "react";

// Dữ liệu công khai cho trang chủ khách mà backend đang làm (xem ghi chú API gửi nhóm backend):
//   GET /api/v1/public/results/recent  — kết quả vừa công bố, chỉ mức giải, KHÔNG có điểm.
//   GET /api/v1/public/stats           — vài con số tổng, không có thông tin cá nhân.
//
// MOCK: khi biến môi trường lúc build NEXT_PUBLIC_LANDING_MOCKS="true", hai hàm dưới trả dữ liệu mẫu
// (source: "mock") và giao diện gắn nhãn "Dữ liệu mẫu". Không bật cờ thì gọi API thật; API chưa có
// (404) hoặc lỗi thì trả null và mục đó ẩn đi, nên số mẫu không bao giờ lên production như số thật.
// Khi backend xong: bỏ cờ là xong, không phải sửa giao diện.

export const LANDING_MOCKS = process.env.NEXT_PUBLIC_LANDING_MOCKS === "true";

export type Source = "api" | "mock";
/** Hạng huy chương BTC gắn cho giải (viền vàng, bạc, đồng); `null` khi giải không xếp hạng. */
export type Medal = "GOLD" | "SILVER" | "BRONZE";

export interface RecentResult {
  readonly competition: { readonly slug: string; readonly title: string };
  readonly publishedAt: string;
  /** Đội đạt giải. Không có điểm, không có thứ hạng cuối (giống API-19). */
  readonly winners: readonly {
    readonly awardTitle: string;
    readonly medal: Medal | null;
    readonly teamName: string;
    readonly logoUrl: string | null;
    /** Mã trường của thành viên, ví dụ "DUT", mỗi trường một lần. */
    readonly universities: readonly string[];
  }[];
}

export interface PublicStats {
  readonly openCompetitions: number;
  readonly teams: number;
  readonly students: number;
  readonly universities: number;
}

export interface Loaded<T> {
  readonly source: Source;
  readonly data: T;
}

const MOCK_RESULTS: readonly RecentResult[] = [
  {
    competition: { slug: "cuoc-thi-mau-1", title: "Cuộc thi mẫu 1 · Hackathon 48h" },
    publishedAt: "2026-12-12T13:00:00Z",
    winners: [
      {
        awardTitle: "Giải nhất",
        medal: "GOLD",
        teamName: "Đội mẫu A",
        logoUrl: null,
        universities: ["DUT", "DUE", "VKU"],
      },
      {
        awardTitle: "Giải nhì",
        medal: "SILVER",
        teamName: "Đội mẫu B",
        logoUrl: null,
        universities: ["UED"],
      },
      {
        awardTitle: "Giải ba",
        medal: "BRONZE",
        teamName: "Đội mẫu C",
        logoUrl: null,
        universities: ["SMP", "UFLS"],
      },
    ],
  },
  {
    competition: { slug: "cuoc-thi-mau-2", title: "Cuộc thi mẫu 2 · Khởi nghiệp 3 vòng" },
    publishedAt: "2026-12-05T13:00:00Z",
    winners: [
      {
        awardTitle: "Giải nhất",
        medal: "GOLD",
        teamName: "Đội mẫu D",
        logoUrl: null,
        universities: ["DUE", "UTE"],
      },
      {
        awardTitle: "Giải nhì",
        medal: "SILVER",
        teamName: "Đội mẫu E",
        logoUrl: null,
        universities: ["VNUK", "DUT"],
      },
      {
        awardTitle: "Giải ba",
        medal: "BRONZE",
        teamName: "Đội mẫu F",
        logoUrl: null,
        universities: ["UDCK"],
      },
    ],
  },
];

const MOCK_STATS: PublicStats = { openCompetitions: 6, teams: 128, students: 540, universities: 9 };

async function getJson(url: string): Promise<unknown> {
  try {
    const response = await fetch(url, { headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    const body: unknown = await response.json().catch(() => null);
    return typeof body === "object" && body !== null && "data" in body ? body.data : null;
  } catch {
    return null;
  }
}

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function parseStats(data: unknown): PublicStats | null {
  if (typeof data !== "object" || data === null) return null;
  const { openCompetitions, teams, students, universities } = data as Record<string, unknown>;
  return isNumber(openCompetitions) &&
    isNumber(teams) &&
    isNumber(students) &&
    isNumber(universities)
    ? { openCompetitions, teams, students, universities }
    : null;
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;

function parseWinner(value: unknown): RecentResult["winners"][number] | null {
  const w = record(value);
  if (!w || typeof w.awardTitle !== "string" || typeof w.teamName !== "string") return null;
  const medal = w.medal === "GOLD" || w.medal === "SILVER" || w.medal === "BRONZE" ? w.medal : null;
  return {
    awardTitle: w.awardTitle,
    medal,
    teamName: w.teamName,
    logoUrl: typeof w.logoUrl === "string" ? w.logoUrl : null,
    universities: Array.isArray(w.universities)
      ? w.universities.filter((code): code is string => typeof code === "string")
      : [],
  };
}

/** Chỉ giữ mục đúng hình dạng; trường lạ (ví dụ điểm) bị bỏ, không bao giờ hiện ra. */
export function parseResults(data: unknown): RecentResult[] | null {
  if (!Array.isArray(data)) return null;
  const ok = data.flatMap((value): RecentResult[] => {
    const item = record(value);
    const competition = record(item?.competition);
    if (
      !item ||
      !competition ||
      typeof competition.slug !== "string" ||
      typeof competition.title !== "string" ||
      typeof item.publishedAt !== "string" ||
      !Number.isFinite(Date.parse(item.publishedAt)) ||
      !Array.isArray(item.winners) ||
      !item.winners.length
    )
      return [];
    const winners = item.winners.map(parseWinner);
    if (winners.some((w) => w === null)) return [];
    return [
      {
        competition: { slug: competition.slug, title: competition.title },
        publishedAt: item.publishedAt,
        winners: winners as RecentResult["winners"][number][],
      },
    ];
  });
  return ok.length > 0 ? ok : null;
}

export async function loadPublicStats(): Promise<Loaded<PublicStats> | null> {
  if (LANDING_MOCKS) return { source: "mock", data: MOCK_STATS };
  const data = parseStats(await getJson("/api/v1/public/stats"));
  return data ? { source: "api", data } : null;
}

export async function loadRecentResults(): Promise<Loaded<readonly RecentResult[]> | null> {
  if (LANDING_MOCKS) return { source: "mock", data: MOCK_RESULTS };
  const data = parseResults(await getJson("/api/v1/public/results/recent?limit=6"));
  return data ? { source: "api", data } : null;
}

export const MOCK_STATS_LOADED: Loaded<PublicStats> | undefined = LANDING_MOCKS
  ? { source: "mock", data: MOCK_STATS }
  : undefined;
export const MOCK_RESULTS_LOADED: Loaded<readonly RecentResult[]> | undefined = LANDING_MOCKS
  ? { source: "mock", data: MOCK_RESULTS }
  : undefined;

/**
 * `undefined` khi đang tải, `null` khi không có dữ liệu (mục đó ẩn). `initial` cho phép dựng sẵn dữ
 * liệu mẫu ngay từ máy chủ khi bật cờ mẫu.
 */
export function useLoaded<T>(
  load: () => Promise<Loaded<T> | null>,
  initial?: Loaded<T>,
): Loaded<T> | null | undefined {
  const [state, setState] = useState<Loaded<T> | null | undefined>(initial);
  useEffect(() => {
    let active = true;
    void load().then((result) => {
      if (active) setState(result);
    });
    return () => {
      active = false;
    };
  }, [load]);
  return state;
}
