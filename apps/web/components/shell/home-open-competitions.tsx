"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { CompetitionCard } from "@/components/competitions/competition-card";
import {
  buildCompetitionsApiUrl,
  DEFAULT_PORTAL_FILTERS,
  type CompetitionCardItem,
} from "@/components/competitions/portal-model";
import { actionStyles } from "@/components/ui/action-styles";
import { EmptyState, LoadingSkeleton } from "@/components/ui/states";

type State =
  | { readonly kind: "loading" }
  | { readonly kind: "error" }
  | {
      readonly kind: "ready";
      readonly items: readonly CompetitionCardItem[];
      readonly serverTime: string;
    };

const SHOWN = 3;
// Lấy dư một ít vì cuộc thi đã công bố có thể đã qua hạn đăng ký.
const API_URL = buildCompetitionsApiUrl({
  ...DEFAULT_PORTAL_FILTERS,
  status: "PUBLISHED",
  sort: "registrationDeadline,asc;title,asc",
  size: 10,
});

/** Mục "Cuộc thi đang mở đăng ký" trên trang chủ: chỉ dữ liệu thật từ API-16, trống thì nói rõ. */
export function HomeOpenCompetitions({ isGuest }: { readonly isGuest: boolean }) {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    fetch(API_URL, { headers: { Accept: "application/json" }, signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return setState({ kind: "error" });
        const body: unknown = await response.json().catch(() => null);
        const data =
          typeof body === "object" && body !== null && "data" in body ? body.data : undefined;
        const header = Date.parse(response.headers.get("date") ?? "");
        const now = Number.isFinite(header) ? header : Date.now();
        const items = (Array.isArray(data) ? (data as CompetitionCardItem[]) : [])
          .filter((item) => Date.parse(item.registrationDeadline) > now)
          .slice(0, SHOWN);
        setState({ kind: "ready", items, serverTime: new Date(now).toISOString() });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState({ kind: "error" });
      });
    return () => controller.abort();
  }, []);

  return (
    <section aria-labelledby="cuoc-thi-dang-mo" className="mt-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="cuoc-thi-dang-mo" className="text-xl md:text-2xl">
          Cuộc thi đang mở đăng ký
        </h2>
        <Link
          href="/competitions"
          prefetch={false}
          className="inline-flex min-h-touch items-center font-medium text-primary underline-offset-4 hover:underline"
        >
          Xem cổng cuộc thi →
        </Link>
      </div>
      <div className="mt-4">
        {state.kind === "loading" && (
          <LoadingSkeleton variant="card" count={1} label="Đang tải cuộc thi đang mở" />
        )}
        {state.kind === "error" && (
          <p className="text-muted">
            Chưa tải được danh sách lúc này. Bạn vẫn có thể mở cổng cuộc thi để xem.
          </p>
        )}
        {state.kind === "ready" && state.items.length === 0 && (
          <EmptyState
            headingLevel={3}
            icon="calendar"
            title="Chưa có cuộc thi nào đang mở"
            description={
              isGuest
                ? "Cuộc thi mới sẽ hiện ở đây ngay khi ban tổ chức công bố. Bạn có thể đăng nhập và xác minh sinh viên trước để đăng ký nhanh hơn."
                : "Cuộc thi mới sẽ hiện ở đây ngay khi ban tổ chức công bố."
            }
            action={
              isGuest ? (
                <Link href="/login" prefetch={false} className={actionStyles("secondary")}>
                  Đăng nhập trước
                </Link>
              ) : undefined
            }
          />
        )}
        {state.kind === "ready" && state.items.length > 0 && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {state.items.map((item) => (
              <CompetitionCard key={item.id} competition={item} serverTime={state.serverTime} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
