"use client";

import Link from "next/link";

import { CompetitionCard } from "@/components/competitions/competition-card";
import { actionStyles } from "@/components/ui/action-styles";
import { EmptyState, LoadingSkeleton } from "@/components/ui/states";

import { useOpenCompetitions } from "./open-competitions";

const SHOWN = 3;

/** Mục "Cuộc thi đang mở đăng ký" trên trang chủ: chỉ dữ liệu thật từ API-16, trống thì nói rõ. */
export function HomeOpenCompetitions({ isGuest }: { readonly isGuest: boolean }) {
  const loaded = useOpenCompetitions({ owner: true });
  const state = loaded === null ? ({ kind: "loading" } as const) : loaded;
  const items = state.kind === "ready" ? state.items.slice(0, SHOWN) : [];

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
        {state.kind === "ready" && items.length === 0 && (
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
        {state.kind === "ready" && items.length > 0 && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {items.map((item) => (
              <CompetitionCard key={item.id} competition={item} serverTime={state.serverTime} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
