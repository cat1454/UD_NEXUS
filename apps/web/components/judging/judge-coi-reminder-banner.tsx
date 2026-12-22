"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { actionStyles } from "@/components/ui/action-styles";

export function JudgeCoiReminderBanner({
  competitions,
}: {
  readonly competitions: readonly { id: string; title: string }[];
}) {
  const pathname = usePathname();
  if (pathname === "/judge/conflicts" || competitions.length === 0) return null;
  return (
    <div
      role="status"
      className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning bg-warning-subtle p-4 md:mx-6"
    >
      <p className="min-w-0 break-words text-sm font-medium">
        Bạn chưa khai báo xung đột lợi ích cho {competitions.length} cuộc thi. Hãy khai báo trước
        khi xem bài phân công.
      </p>
      <Link
        className={actionStyles("cta")}
        href={`/judge/conflicts?competitionId=${encodeURIComponent(competitions[0]!.id)}`}
      >
        Khai báo xung đột lợi ích
      </Link>
    </div>
  );
}
