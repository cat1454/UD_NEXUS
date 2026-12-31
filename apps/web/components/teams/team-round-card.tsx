// Vòng thi hiện tại của đội (SC-09): tình trạng, hạn nộp và lối vào hồ sơ đứng đầu không gian đội.
import Link from "next/link";
import type { ReactNode } from "react";

import { Icon, StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import type { TeamSpaceData } from "@/lib/teams/api-client";
import { formatVietnamDateTime } from "@/lib/teams/view-models";

type CurrentRound = NonNullable<TeamSpaceData["currentRound"]>;

/** Vòng còn nhận hồ sơ: đang mở và chưa qua hạn theo giờ máy chủ. Trang nộp bài vẫn kiểm tra lại. */
export function isRoundAccepting(
  round: Pick<CurrentRound, "status" | "submissionDeadline">,
  serverNowIso: string | undefined,
): boolean {
  if (round.status !== "OPEN") return false;
  return (
    serverNowIso === undefined || Date.parse(serverNowIso) < Date.parse(round.submissionDeadline)
  );
}

export function TeamRoundCard({
  teamId,
  round,
  serverNowIso,
  isWithdrawn,
  children,
}: {
  readonly teamId: string;
  readonly round: CurrentRound;
  readonly serverNowIso: string | undefined;
  readonly isWithdrawn: boolean;
  /** Lối đi phụ thêm vào sau hai nút chính. */
  readonly children?: ReactNode;
}) {
  const isAccepting = isRoundAccepting(round, serverNowIso);
  return (
    <section
      aria-labelledby="current-round-heading"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="current-round-heading" className="text-lg text-text [overflow-wrap:anywhere]">
          Vòng thi hiện tại: {round.name}
        </h2>
        <StatusBadge status={round.status} />
      </div>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted">Hạn nộp bài (GMT+7)</dt>
          <dd className="font-medium text-text tabular-nums">
            {formatVietnamDateTime(round.submissionDeadline)}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted">Mở vòng (GMT+7)</dt>
          <dd className="font-medium text-text tabular-nums">
            {formatVietnamDateTime(round.opensAt)}
          </dd>
        </div>
      </dl>
      {!isWithdrawn && (
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
          {/* Lối vào SC-10 từ không gian đội; quyền soạn/nộp vẫn do trang và API kiểm tra. */}
          <Link
            href={{ pathname: `/teams/${teamId}/submissions/${round.id}` }}
            prefetch={false}
            className={actionStyles(isAccepting ? "primary" : "secondary", "sm")}
          >
            {isAccepting ? "Soạn hồ sơ vòng này" : "Xem hồ sơ vòng này"}
            <Icon name="arrow-right" />
          </Link>
          <Link
            href={{ pathname: `/teams/${teamId}/mentoring` }}
            prefetch={false}
            className={actionStyles("secondary", "sm")}
          >
            Lịch cố vấn và góp ý
          </Link>
          {children}
        </div>
      )}
    </section>
  );
}
