// Cơ cấu giải thưởng (design-system.md §13): giải cao nhất nằm trên nền màu của cuộc thi, kèm hình
// Ban tổ chức chọn, các giải sau xếp thành thang, số tiền thẳng cột để so nhanh.
import { cx } from "@/components/ui/cx";
import { competitionStage } from "@/lib/competition-color";
import type { CompetitionAppearance } from "@/lib/competitions/appearance";

import type { ParsedPrizeStructure, PrizeItem } from "./detail-view-models";
import { PrizeEmblem, hasPrizeEmblem, type Medal } from "./prize-emblem";

interface PrizeTier {
  readonly medal: Medal | null;
  readonly item: PrizeItem;
}

const RANKS: Record<Medal, number> = { GOLD: 1, SILVER: 2, BRONZE: 3 };

export interface PrizeSectionProps {
  readonly prizes: ParsedPrizeStructure;
  readonly competitionId: string;
  readonly appearance?: CompetitionAppearance | null | undefined;
}

export function PrizeSection({ prizes, competitionId, appearance }: PrizeSectionProps) {
  const { first, second, third, specials, notes } = prizes;
  const tiers: readonly PrizeTier[] = [
    ...(first ? [{ medal: "GOLD" as const, item: first }] : []),
    ...(second ? [{ medal: "SILVER" as const, item: second }] : []),
    ...(third ? [{ medal: "BRONZE" as const, item: third }] : []),
    ...specials.map((item) => ({ medal: null, item })),
  ];
  const [lead, ...rest] = tiers;
  return (
    <section aria-labelledby="prizes-heading" className="flex min-w-0 flex-col gap-2">
      <div
        className="relative min-w-0 overflow-hidden rounded-xl p-6 sm:p-10"
        style={competitionStage(competitionId, appearance?.themeColor)}
      >
        <h2 id="prizes-heading" className="text-xl font-semibold">
          Cơ cấu giải thưởng
        </h2>
        {lead !== undefined && (
          <div
            data-podium-rank={lead.medal === null ? undefined : RANKS[lead.medal]}
            className={cx(
              "mt-8 grid min-w-0 items-end gap-x-8 gap-y-6",
              hasPrizeEmblem(appearance) && "sm:grid-cols-[minmax(0,1fr)_11rem]",
            )}
          >
            <div className="flex min-w-0 flex-col gap-2">
              <h3 className="text-xl font-semibold text-(--stage-accent) sm:text-2xl">
                {lead.item.title}
              </h3>
              {lead.item.amount !== null && (
                <p className="text-4xl leading-none font-bold tracking-[-0.03em] tabular-nums [overflow-wrap:anywhere] sm:text-6xl">
                  {lead.item.amount}
                </p>
              )}
              {lead.item.perks !== null && (
                <p className="mt-2 max-w-[40ch] text-lg leading-snug [overflow-wrap:anywhere]">
                  {lead.item.perks}
                </p>
              )}
            </div>
            <PrizeEmblem
              appearance={appearance}
              medal={lead.medal}
              className="order-first w-28 sm:order-last sm:-mt-14 sm:w-full"
            />
          </div>
        )}
      </div>

      {rest.length > 0 && (
        <ul className="min-w-0 divide-y divide-border">
          {rest.map(({ medal, item }) => (
            <li
              key={`${item.title}-${item.amount ?? ""}`}
              data-podium-rank={medal === null ? undefined : RANKS[medal]}
              className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1 py-5"
            >
              <PrizeEmblem
                appearance={appearance?.prizeImageUrl ? null : appearance}
                medal={medal}
                className="w-12 sm:w-14"
              />
              <div className="min-w-0 flex-1 basis-48">
                <h3 className="text-lg font-semibold text-text [overflow-wrap:anywhere]">
                  {item.title}
                </h3>
                {item.perks !== null && (
                  <p className="text-base text-muted [overflow-wrap:anywhere]">{item.perks}</p>
                )}
              </div>
              {item.amount !== null && (
                <p className="text-2xl font-bold text-text tabular-nums sm:text-3xl">
                  {item.amount}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {notes.length > 0 && (
        <div className="flex flex-col gap-1 pt-3 text-base text-text">
          {notes.map((note) => (
            <p key={note} className="[overflow-wrap:anywhere]">
              {note}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
