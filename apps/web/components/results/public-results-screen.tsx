"use client";
// SC-03 (T-078): bảng kết quả công khai Lớp 1. Dữ liệu lấy từ API-19 ở trình duyệt, không có trong HTML
// của trang. Chỉ đội đạt giải hoặc đi tiếp; không có điểm và thứ hạng (QT10).
import { useEffect, useState } from "react";

import { EmptyState, ErrorAlert, LoadingSkeleton, NotFoundState } from "@/components/ui";

import {
  NETWORK_PROBLEM,
  classifyPublic,
  formatPublishTime,
  publicResultsPath,
  type PublicItem,
  type PublicState,
} from "./outcome-logic";

function ResultCard({ item }: { readonly item: PublicItem }) {
  return (
    <li className="rounded-lg border border-border bg-surface p-4 shadow-sm">
      <h3 className="text-lg">
        {item.outcome === "AWARDED" ? (item.awardTitle ?? "Đạt giải") : "Đi tiếp"}
        <span className="text-muted"> · </span>
        {item.teamName}
      </h3>
      {item.schools.length > 0 && (
        <ul aria-label={`Trường của ${item.teamName}`} className="mt-2 flex flex-wrap gap-2">
          {item.schools.map((school) => (
            <li key={school.code} className="rounded-sm bg-surface-sunken px-2 py-0.5 text-sm">
              <span className="font-semibold">{school.code}</span>
              <span className="text-muted"> · {school.name}</span>
            </li>
          ))}
        </ul>
      )}
      {item.summary && <p className="mt-2">{item.summary}</p>}
      {item.productLinks.length > 0 && (
        <ul aria-label={`Sản phẩm của ${item.teamName}`} className="mt-2 flex flex-col">
          {item.productLinks.map((link) => (
            <li key={link.url}>
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-touch items-center font-medium text-primary underline"
              >
                Xem sản phẩm ({link.host})
                <span className="sr-only"> của {item.teamName} (mở trong tab mới)</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Group({
  title,
  items,
}: {
  readonly title: string;
  readonly items: readonly PublicItem[];
}) {
  if (items.length === 0) return null;
  return (
    <section className="mt-6" aria-label={title}>
      <h2 className="text-xl">{title}</h2>
      <ul className="mt-3 flex flex-col gap-3">
        {items.map((item) => (
          <ResultCard key={`${item.teamName}-${item.outcome}`} item={item} />
        ))}
      </ul>
    </section>
  );
}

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
  const { data } = state;
  const isEmpty = data.awarded.length === 0 && data.advanced.length === 0;
  return (
    <div>
      <h1 className="text-2xl md:text-3xl">
        Kết quả {data.competitionName} · {data.roundName}
      </h1>
      {isEmpty ? (
        <div className="mt-4">
          <EmptyState
            title="Chưa có đội nào được công bố"
            description="Kết quả đã công bố nhưng chưa có đội đạt giải hoặc đi tiếp."
          />
        </div>
      ) : (
        <>
          <Group title="Đội đạt giải" items={data.awarded} />
          <Group title="Đội đi tiếp" items={data.advanced} />
        </>
      )}
      <p className="mt-6 text-muted">Điểm số và thứ hạng chi tiết chỉ gửi riêng cho từng đội.</p>
    </div>
  );
}
