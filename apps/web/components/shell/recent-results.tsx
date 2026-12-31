"use client";

import Image from "next/image";
import Link from "next/link";

import { formatDateTimeGmt7 } from "@/components/competitions/portal-model";
import { cx } from "@/components/ui/cx";

import {
  loadRecentResults,
  MOCK_RESULTS_LOADED,
  useLoaded,
  type Medal,
  type RecentResult,
} from "./public-landing-data";

// Kết quả vừa công bố của các cuộc thi: đội đạt giải với tên giải do BTC đặt và viền vàng, bạc, đồng
// quanh logo đội theo hạng huy chương BTC gắn cho giải. Không hiện điểm hay thứ hạng (kết quả công
// khai không công bố điểm). Chỉ hiện khi có dữ liệu: API công khai thật, hoặc dữ liệu mẫu khi bật cờ
// NEXT_PUBLIC_LANDING_MOCKS (gắn nhãn, không có liên kết).

const RINGS: Record<Medal, string> = { GOLD: "#d4a017", SILVER: "#9ca3af", BRONZE: "#b8743d" };
const ORDER: Record<Medal, number> = { GOLD: 0, SILVER: 1, BRONZE: 2 };
const NEUTRAL = "#cbd5e1";

/** Khung này đứng cùng phần số liệu và phải vừa một màn hình; phần còn lại xem ở cổng cuộc thi. */
const MAX_RESULTS = 2;
const MAX_WINNERS = 3;

const SCHOOL_CODES = new Set(["DUT", "DUE", "VKU", "UTE", "UED", "UFLS", "SMP", "VNUK", "UDCK"]);

function TeamMark({ name, logo, ring }: { name: string; logo: string | null; ring: string }) {
  const initials = name
    .split(/\s+/)
    .slice(-2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full border-[3px] bg-primary-subtle font-semibold text-primary-hover"
      style={{ borderColor: ring }}
    >
      {logo ? (
        // Logo đội do người dùng tải lên, đường dẫn từ API.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt="" className="size-full object-cover" />
      ) : (
        initials
      )}
    </span>
  );
}

function ResultCard({
  result,
  mock,
  wide,
}: {
  result: RecentResult;
  mock: boolean;
  /** Chỉ có một cuộc thi: thẻ trải hết chiều ngang, đội đạt giải nằm bên phải tên cuộc thi. */
  wide: boolean;
}) {
  const title = mock ? (
    result.competition.title
  ) : (
    <Link
      href={{ pathname: `/competitions/${result.competition.slug}/results` }}
      prefetch={false}
      className="underline-offset-4 hover:text-primary hover:underline"
    >
      {result.competition.title}
    </Link>
  );
  const winners = [...result.winners].sort(
    (a, b) => (a.medal ? ORDER[a.medal] : 3) - (b.medal ? ORDER[b.medal] : 3),
  );
  const hiddenCount = winners.length - MAX_WINNERS;
  return (
    <li
      className={cx(
        "min-w-0 border-t-4 border-primary pt-4",
        wide && "md:grid md:grid-cols-2 md:gap-10",
      )}
    >
      <div>
        <h3 className={cx("font-semibold", wide ? "text-xl md:text-2xl" : "text-lg")}>{title}</h3>
        <p className="mt-0.5 text-sm text-muted">
          Công bố {formatDateTimeGmt7(result.publishedAt)}
        </p>
      </div>
      <ol className={cx("mt-3 divide-y divide-border", wide && "md:mt-0")}>
        {winners.slice(0, MAX_WINNERS).map((winner) => {
          const ring = winner.medal ? RINGS[winner.medal] : NEUTRAL;
          return (
            <li key={winner.teamName} className="flex items-center gap-3 py-2.5">
              <TeamMark name={winner.teamName} logo={winner.logoUrl} ring={ring} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{winner.teamName}</span>
                <span className="flex items-center gap-1.5 text-sm text-muted">
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: ring }}
                  />
                  {winner.awardTitle}
                </span>
              </span>
              <span className="flex shrink-0 -space-x-1.5">
                {winner.universities
                  .filter((code) => SCHOOL_CODES.has(code))
                  .map((code) => (
                    <Image
                      key={code}
                      src={`/schools/${code.toLowerCase()}.png`}
                      alt={code}
                      title={code}
                      width={24}
                      height={24}
                      className="rounded-full bg-surface ring-2 ring-surface"
                    />
                  ))}
              </span>
            </li>
          );
        })}
        {hiddenCount > 0 && (
          <li className="pt-2.5 text-sm text-muted">và {hiddenCount} giải khác</li>
        )}
      </ol>
    </li>
  );
}

export function RecentResults() {
  const loaded = useLoaded(loadRecentResults, MOCK_RESULTS_LOADED);
  if (!loaded) return null;
  const mock = loaded.source === "mock";
  const results = loaded.data.slice(0, MAX_RESULTS);
  const wide = results.length === 1;
  return (
    <section aria-labelledby="ket-qua-moi" className="mt-12 md:mt-16">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="ket-qua-moi" className="text-3xl text-balance md:text-4xl">
          Kết quả vừa công bố
        </h2>
        {mock && (
          <span className="rounded-full bg-warning-subtle px-3 py-0.5 text-sm font-semibold text-warning">
            Dữ liệu mẫu
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <p className="max-w-2xl text-muted">
          Đội đạt giải ở các cuộc thi mới công bố. Trang kết quả công khai không hiện điểm.
        </p>
        <Link
          href={{ pathname: "/competitions", query: { phase: "PAST" } }}
          prefetch={false}
          className="inline-flex min-h-target items-center font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
        >
          Xem các cuộc thi đã tổ chức
        </Link>
      </div>
      <ul className={cx("mt-6 grid gap-8", !wide && "md:grid-cols-2")}>
        {results.map((result) => (
          <ResultCard key={result.competition.slug} result={result} mock={mock} wide={wide} />
        ))}
      </ul>
    </section>
  );
}
