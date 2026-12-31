// Phần vinh danh của kết quả công khai (design-system.md §13): đội cao nhất là tiêu đề của trang, các hạng
// sau đứng cạnh nhau, giải khác xếp thành bảng tên. Không có điểm và thứ hạng nội bộ (QT10).
import Image from "next/image";
import type { ComponentProps, CSSProperties, ReactNode } from "react";

import { PrizeEmblem, hasPrizeEmblem } from "@/components/competitions/prize-emblem";
import { cx } from "@/components/ui/cx";
import type { CompetitionAppearance } from "@/lib/competitions/appearance";
import { schoolVisual } from "@/lib/schools";

import type { PublicItem } from "./outcome-logic";
import { TeamPhoto } from "./team-photo";

const MEDALS = ["GOLD", "SILVER", "BRONZE"] as const;

export interface AwardTiers {
  /** Nhóm đứng đầu: hạng cao nhất đang có đội; null khi không giải nào gắn huy chương. */
  readonly lead: { readonly medal: (typeof MEDALS)[number]; readonly winners: PublicItem[] } | null;
  readonly runnersUp: readonly PublicItem[];
  readonly others: readonly PublicItem[];
}

export function splitAwardTiers(items: readonly PublicItem[]): AwardTiers {
  const [lead, ...rest] = MEDALS.map((medal) => ({
    medal,
    winners: items.filter((item) => item.medal === medal),
  })).filter(({ winners }) => winners.length > 0);
  return {
    lead: lead ?? null,
    runnersUp: rest.flatMap(({ winners }) => winners),
    others: items.filter((item) => item.medal === null),
  };
}

function awardLabel(item: PublicItem): string {
  return item.outcome === "AWARDED" ? (item.awardTitle ?? "Đạt giải") : "Đi tiếp";
}

/** Tên đội trên sân khấu: tên ngắn chiếm hết bề ngang, tên dài lùi một bậc để không quá ba dòng. */
function leadNameSize(name: string, isBesidePhoto: boolean): string {
  if (name.length <= 12 && !isBesidePhoto) return "text-6xl sm:text-7xl lg:text-8xl";
  return name.length <= 28
    ? "text-5xl sm:text-6xl lg:text-7xl"
    : "text-4xl sm:text-5xl lg:text-6xl";
}

export function LeadWinners({
  lead,
  appearance,
  header,
}: {
  readonly lead: NonNullable<AwardTiers["lead"]>;
  readonly appearance: CompetitionAppearance | null;
  /** Tên cuộc thi và vòng: trên máy tính nằm đầu cột chữ, trên điện thoại nằm dưới huy chương. */
  readonly header: ReactNode;
}) {
  // Có ảnh đội thì ảnh là hình chính, hình giải thưởng thu nhỏ đứng cạnh tên giải.
  const hasPhoto = lead.winners.some((item) => item.photoUrl !== null);
  if (hasPhoto) {
    return (
      <div className="flex min-w-0 flex-col gap-10">
        {header}
        <ul aria-label="Đội đứng đầu" className="flex min-w-0 flex-col gap-16">
          {lead.winners.map((item) => (
            <li
              key={item.teamName}
              className={cx(
                "grid min-w-0 items-center gap-x-12 gap-y-8",
                item.photoUrl !== null && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]",
              )}
            >
              <LeadText item={item} emblem={{ appearance, medal: lead.medal }} />
              {item.photoUrl !== null && (
                <TeamPhoto
                  teamName={item.teamName}
                  photoUrl={item.photoUrl}
                  className="order-first w-full lg:order-last lg:max-w-[96svh] lg:justify-self-end"
                />
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div
      className={cx(
        "grid min-w-0 gap-x-12 gap-y-8",
        hasPrizeEmblem(appearance) && "lg:grid-cols-[minmax(0,1fr)_20rem]",
      )}
    >
      <div className="flex min-w-0 flex-col justify-between gap-10 lg:pb-4">
        {header}
        <ul aria-label="Đội đứng đầu" className="flex min-w-0 flex-col gap-12">
          {lead.winners.map((item) => (
            <li key={item.teamName}>
              <LeadText item={item} />
            </li>
          ))}
        </ul>
      </div>
      <PrizeEmblem
        appearance={appearance}
        medal={lead.medal}
        className="order-first w-40 sm:w-56 lg:order-last lg:w-full lg:self-end"
      />
    </div>
  );
}

function LeadText({
  item,
  emblem,
}: {
  readonly item: PublicItem;
  readonly emblem?: ComponentProps<typeof PrizeEmblem>;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <h3 className="flex min-w-0 flex-col gap-3">
        <span className="flex min-w-0 items-center gap-4 text-2xl font-semibold text-(--stage-accent) sm:text-3xl">
          {emblem !== undefined && <PrizeEmblem {...emblem} className="w-16 sm:w-20" />}
          {awardLabel(item)}
        </span>
        <span
          className={cx(
            "leading-[1.08] font-bold tracking-[-0.03em] text-balance [overflow-wrap:anywhere]",
            leadNameSize(item.teamName, item.photoUrl !== null),
          )}
        >
          {item.teamName}
        </span>
      </h3>
      {item.summary && (
        <p className="max-w-[34ch] text-xl leading-snug text-pretty sm:text-2xl">{item.summary}</p>
      )}
      <Schools item={item} isLarge />
      <ProductLinks item={item} className="text-current" />
    </div>
  );
}

/** Khung 3:2 theo chiều cao màn hình, để ảnh, tên đội và trường cùng nằm trong một màn hình. */
const RANK_FRAME = "mb-2 w-full max-w-[max(16rem,54svh)]";
const RANKS = { GOLD: "1", SILVER: "2", BRONZE: "3" } as const;

export function RunnersUp({
  items,
  appearance,
  frameStyle,
}: {
  readonly items: readonly PublicItem[];
  readonly appearance: CompetitionAppearance | null;
  /** Màu cuộc thi cho khung của đội chưa có ảnh. */
  readonly frameStyle: CSSProperties;
}) {
  // Một đội có ảnh thì mọi đội đều có khung cùng cỡ, để hạng dưới không lấn hạng trên.
  const hasPhoto = items.some((item) => item.photoUrl !== null);
  return (
    <ul className="grid min-w-0 gap-x-16 gap-y-14 md:grid-cols-2">
      {items.map((item) => (
        <li key={item.teamName} className="flex min-w-0 flex-col gap-6">
          {!hasPhoto && (
            <PrizeEmblem appearance={appearance} medal={item.medal} className="w-24 sm:w-28" />
          )}
          <div className="flex min-w-0 flex-col gap-3">
            {/* Tên giải nằm trên khung để thấy ngay ảnh này của hạng nào. */}
            <h3 className="flex min-w-0 flex-col gap-1">
              <span
                className={cx("font-semibold", hasPhoto ? "mb-2 text-2xl" : "text-lg text-muted")}
              >
                {awardLabel(item)}
              </span>
              {hasPhoto && (
                <RankFrame item={item} appearance={appearance} frameStyle={frameStyle} />
              )}
              <span className="text-4xl leading-tight font-bold tracking-tight text-balance [overflow-wrap:anywhere]">
                {item.teamName}
              </span>
            </h3>
            {item.summary && (
              <p className="max-w-[42ch] text-lg leading-snug text-pretty">{item.summary}</p>
            )}
            <Schools item={item} />
            <ProductLinks item={item} className="text-primary" />
          </div>
        </li>
      ))}
    </ul>
  );
}

function RankFrame({
  item,
  appearance,
  frameStyle,
}: {
  readonly item: PublicItem;
  readonly appearance: CompetitionAppearance | null;
  readonly frameStyle: CSSProperties;
}) {
  if (item.photoUrl !== null) {
    return <TeamPhoto teamName={item.teamName} photoUrl={item.photoUrl} className={RANK_FRAME} />;
  }
  return (
    <span
      aria-hidden="true"
      data-rank-frame={item.medal ?? "NONE"}
      className={cx("flex aspect-3/2 items-center justify-center rounded-lg", RANK_FRAME)}
      style={frameStyle}
    >
      {hasPrizeEmblem(appearance) ? (
        <PrizeEmblem appearance={appearance} medal={item.medal} className="w-2/5" />
      ) : (
        <span className="text-9xl leading-none font-bold text-(--stage-accent)">
          {item.medal === null ? "" : RANKS[item.medal]}
        </span>
      )}
    </span>
  );
}

/** Bảng tên: mỗi đội một hàng ngang, tên đội là chữ lớn nhất của hàng. */
export function HonourRoll({ items }: { readonly items: readonly PublicItem[] }) {
  const hasPhoto = items.some((item) => item.photoUrl !== null);
  return (
    <ul className="min-w-0 divide-y divide-border border-y border-border">
      {items.map((item) => (
        <li
          key={`${item.teamName}-${item.awardTitle ?? ""}`}
          className={cx(
            "grid min-w-0 gap-x-10 gap-y-3 py-6",
            hasPhoto
              ? "md:grid-cols-[14rem_minmax(0,1fr)_minmax(0,1fr)]"
              : "md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]",
          )}
        >
          {/* Hàng chưa có ảnh vẫn giữ cột trống để tên các đội thẳng hàng. */}
          {item.photoUrl !== null ? (
            <TeamPhoto teamName={item.teamName} photoUrl={item.photoUrl} className="w-full" />
          ) : (
            hasPhoto && <span aria-hidden="true" className="max-md:hidden" />
          )}
          <h3 className="flex min-w-0 flex-col">
            <span className="text-base font-semibold text-muted">{awardLabel(item)}</span>
            <span className="text-2xl leading-tight font-bold [overflow-wrap:anywhere] sm:text-3xl">
              {item.teamName}
            </span>
          </h3>
          <div className="flex min-w-0 flex-col gap-3">
            {item.summary && <p className="text-base">{item.summary}</p>}
            <Schools item={item} />
            <ProductLinks item={item} className="text-primary" />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Schools({
  item,
  isLarge = false,
}: {
  readonly item: PublicItem;
  readonly isLarge?: boolean;
}) {
  if (item.schools.length === 0) return null;
  return (
    <ul
      aria-label={`Trường của ${item.teamName}`}
      className={cx("flex min-w-0 flex-col", isLarge ? "gap-3 text-base" : "gap-2 text-sm")}
    >
      {item.schools.map((school) => {
        const { logoSrc } = schoolVisual(school.code);
        return (
          <li key={school.code} className="flex min-w-0 items-center gap-3">
            {logoSrc !== null && (
              <Image
                src={logoSrc}
                alt=""
                width={44}
                height={44}
                className={cx(
                  "shrink-0 rounded-full bg-white object-contain p-1",
                  isLarge ? "size-11" : "size-8",
                )}
              />
            )}
            <span className="min-w-0">
              <span className="font-semibold">{school.code}</span>
              <span> · {school.name}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function ProductLinks({
  item,
  className,
}: {
  readonly item: PublicItem;
  readonly className: string;
}) {
  if (item.productLinks.length === 0) return null;
  return (
    <ul aria-label={`Sản phẩm của ${item.teamName}`} className="flex flex-col">
      {item.productLinks.map((link) => (
        <li key={link.url}>
          <a
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className={cx(
              "inline-flex min-h-touch items-center text-base font-semibold underline underline-offset-4",
              className,
            )}
          >
            Xem sản phẩm ({link.host})
            <span className="sr-only"> của {item.teamName} (mở trong tab mới)</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
