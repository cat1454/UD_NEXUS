"use client";
// SC-03 (T-078): bảng kết quả công khai Lớp 1. Dữ liệu lấy từ API-19 ở trình duyệt, không có trong HTML
// của trang. Chỉ đội đạt giải hoặc đi tiếp; không có điểm và thứ hạng (QT10).
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";

import { CompetitionLogo } from "@/components/competitions/competition-logo";
import { StageBackdrop } from "@/components/competitions/stage-backdrop";
import { EmptyState, ErrorAlert, LoadingSkeleton, NotFoundState } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { competitionStage } from "@/lib/competition-color";

import {
  NETWORK_PROBLEM,
  classifyPublic,
  formatPublishTime,
  publicResultsPath,
  type PublicResults,
  type PublicState,
} from "./outcome-logic";
import { HonourRoll, LeadWinners, RunnersUp, splitAwardTiers } from "./winners";

export function PublicResultsScreen({
  slug,
  roundId,
}: {
  readonly slug: string;
  readonly roundId?: string;
}) {
  const [state, setState] = useState<PublicState | { readonly kind: "loading" }>({
    kind: "loading",
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(publicResultsPath(slug, roundId), { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        let body: unknown = null;
        try {
          body = await response.json();
        } catch {
          body = null;
        }
        setState(classifyPublic(response.status, body));
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState({ kind: "error", problem: NETWORK_PROBLEM });
      });
    return () => controller.abort();
  }, [slug, roundId, attempt]);

  if (state.kind === "loading") return <LoadingSkeleton variant="card" label="Đang tải kết quả" />;
  if (state.kind === "not-found") return <NotFoundState />;
  if (state.kind === "error") {
    return (
      <ErrorAlert
        title="Chưa tải được kết quả"
        message={state.problem.message}
        hint={state.problem.hint}
        correlationId={state.problem.correlationId}
        onRetry={() => {
          setState({ kind: "loading" });
          setAttempt((value) => value + 1);
        }}
      />
    );
  }
  if (state.kind === "not-published") {
    return (
      <div>
        <h1 className="text-2xl">Kết quả cuộc thi</h1>
        <div className="mt-4">
          <EmptyState
            title={
              state.publishAt
                ? `Kết quả sẽ công bố lúc ${formatPublishTime(state.publishAt)}`
                : "Kết quả chưa được công bố"
            }
            description="Quay lại trang này sau thời điểm công bố để xem các đội đạt giải và đi tiếp."
          />
        </div>
      </div>
    );
  }
  return <PublishedResults data={state.data} />;
}

/** Sân khấu tràn hết bề ngang, mang sắc tối của cuộc thi; phần sau trở lại nền trang. */
export function PublishedResults({ data }: { readonly data: PublicResults }) {
  const competition = { id: data.competitionKey, name: data.competitionName };
  const { lead, runnersUp, others } = splitAwardTiers(data.awarded);
  const isEmpty = data.awarded.length === 0 && data.advanced.length === 0;
  const themeColor = data.appearance?.themeColor;
  const header = (
    <header className="flex min-w-0 items-center gap-4">
      {/* Nền đã mang màu cuộc thi nên chỉ hiện ô nhận diện khi có ảnh thật. */}
      {(data.appearance?.logoUrl || data.bannerUrl) && (
        <CompetitionLogo
          id={competition.id}
          title={competition.name}
          slug={data.competitionSlug}
          bannerUrl={data.bannerUrl}
          appearance={data.appearance}
          size="sm"
        />
      )}
      <div className="flex min-w-0 flex-col">
        <h1 className="text-lg leading-snug font-semibold [overflow-wrap:anywhere] sm:text-xl">
          Kết quả {data.competitionName}
        </h1>
        <p className="text-sm sm:text-base">
          {data.roundName}
          {data.publishedAt !== null && <>, công bố lúc {formatPublishTime(data.publishedAt)}</>}
        </p>
      </div>
    </header>
  );
  return (
    <div className="flex min-w-0 flex-col gap-14 sm:gap-20">
      <div
        className="relative isolate -mt-6 min-w-0 pt-6 pb-12 sm:pb-16 md:-mt-8 md:pt-8"
        style={competitionStage(competition.id, themeColor, { isFullBleed: true })}
      >
        <StageBackdrop
          id={competition.id}
          themeColor={themeColor}
          url={data.appearance?.resultsBackgroundUrl}
          isFullBleed
        />
        {lead === null ? (
          header
        ) : (
          <LeadWinners lead={lead} appearance={data.appearance} header={header} />
        )}
      </div>

      {isEmpty && (
        <EmptyState
          title="Chưa có đội nào được công bố"
          description="Kết quả đã công bố nhưng chưa có đội đạt giải hoặc đi tiếp."
        />
      )}
      {runnersUp.length > 0 && (
        <section aria-label="Đội đạt giải">
          <RunnersUp
            items={runnersUp}
            appearance={data.appearance}
            frameStyle={competitionStage(competition.id, themeColor)}
          />
        </section>
      )}
      {others.length > 0 && (
        <section aria-labelledby="other-awards" className="flex min-w-0 flex-col gap-5">
          <h2 id="other-awards" className="text-2xl font-bold sm:text-3xl">
            {lead === null ? "Đội đạt giải" : "Các giải khác"}
          </h2>
          <HonourRoll items={others} />
        </section>
      )}
      {data.advanced.length > 0 && (
        <section aria-labelledby="advanced-teams" className="flex min-w-0 flex-col gap-5">
          <h2 id="advanced-teams" className="text-2xl font-bold sm:text-3xl">
            Đội đi tiếp
          </h2>
          <HonourRoll items={data.advanced} />
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-muted">Điểm số và thứ hạng chi tiết chỉ gửi riêng cho từng đội.</p>
        <Link
          href={`/competitions/${data.competitionSlug}` as Route}
          className={actionStyles("secondary")}
        >
          Xem trang cuộc thi
        </Link>
      </div>
    </div>
  );
}
