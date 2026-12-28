import { cx } from "@/components/ui/cx";
import type { UnitEvidenceFile } from "@/lib/organizer-units/files";

/** Liên kết mở minh chứng cho người thẩm định, dù đơn vị gửi tệp hay đường dẫn. */
export function UnitEvidenceLink({
  unit,
  className,
}: {
  readonly unit: {
    readonly name: string;
    readonly evidenceUrl: string | null;
    readonly evidenceFile?: UnitEvidenceFile | null;
  };
  readonly className?: string;
}) {
  const href = unit.evidenceFile?.url ?? unit.evidenceUrl;
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cx("inline-flex items-center text-primary underline", className)}
    >
      Xem minh chứng<span className="sr-only"> của {unit.name} (mở thẻ mới)</span>
    </a>
  );
}
