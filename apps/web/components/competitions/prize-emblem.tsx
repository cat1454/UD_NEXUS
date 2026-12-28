// Hình đi kèm giải thưởng do Ban tổ chức chọn (design-system.md §13): ảnh tự tải, huy chương hoặc cúp phẳng.
// Tên giải luôn viết bằng chữ bên cạnh nên hình ẩn với trình đọc màn hình.
import { cx } from "@/components/ui/cx";
import type { CompetitionAppearance } from "@/lib/competitions/appearance";

export type Medal = "GOLD" | "SILVER" | "BRONZE";

const RANKS: Record<Medal, string> = { GOLD: "1", SILVER: "2", BRONZE: "3" };
const METALS: Record<Medal, { readonly face: string; readonly edge: string }> = {
  GOLD: { face: "#f2c230", edge: "#c48f10" },
  SILVER: { face: "#d3dae1", edge: "#97a3af" },
  BRONZE: { face: "#d9935f", edge: "#a8632f" },
};
/** Giải không gắn hạng: xám, không giả làm vàng, bạc hay đồng. */
const UNRANKED = { face: "#e4e8ee", edge: "#8593a3" };
const INK = "#1d2733";

export function hasPrizeEmblem(appearance: CompetitionAppearance | null | undefined): boolean {
  return (
    appearance !== null &&
    appearance !== undefined &&
    (appearance.prizeImageUrl !== null || appearance.prizeEmblem !== "NONE")
  );
}

export function PrizeEmblem({
  appearance,
  medal,
  className,
}: {
  readonly appearance: CompetitionAppearance | null | undefined;
  readonly medal: Medal | null;
  readonly className?: string;
}) {
  if (!appearance || !hasPrizeEmblem(appearance)) return null;
  if (appearance.prizeImageUrl !== null) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={appearance.prizeImageUrl}
        alt=""
        data-prize-emblem="IMAGE"
        className={cx("block aspect-square shrink-0 object-contain", className)}
      />
    );
  }
  const metal = medal === null ? UNRANKED : METALS[medal];
  const rank = medal === null ? null : RANKS[medal];
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 96 96"
      data-prize-emblem={appearance.prizeEmblem}
      data-medal={medal ?? "NONE"}
      className={cx("block aspect-square shrink-0", className)}
    >
      {appearance.prizeEmblem === "CUP" ? (
        <>
          <path
            d="M26 20H12v8c0 11 7 18 17 19M70 20h14v8c0 11-7 18-17 19"
            fill="none"
            stroke={metal.edge}
            strokeWidth="6"
          />
          <path d="M24 10h48v24c0 16-10 26-24 26S24 50 24 34z" fill={metal.face} />
          <path d="M43 58h10v16H43z" fill={metal.edge} />
          <path d="M30 74h36v12H30z" fill={metal.edge} />
          <Rank text={rank} y={43} size={26} />
        </>
      ) : (
        <>
          <path d="M22 4h20l14 32H38z" fill="#ffffff" stroke={metal.edge} strokeWidth="2" />
          <path d="M74 4H54L40 36h18z" fill="#ffffff" stroke={metal.edge} strokeWidth="2" />
          <circle cx="48" cy="60" r="31" fill={metal.edge} />
          <circle cx="48" cy="60" r="25" fill={metal.face} />
          <Rank text={rank} y={71} size={32} />
        </>
      )}
    </svg>
  );
}

function Rank({
  text,
  y,
  size,
}: {
  readonly text: string | null;
  readonly y: number;
  readonly size: number;
}) {
  if (text === null) return null;
  return (
    <text
      x="48"
      y={y}
      fill={INK}
      fontSize={size}
      fontWeight="700"
      textAnchor="middle"
      style={{ fontFamily: "inherit" }}
    >
      {text}
    </text>
  );
}
