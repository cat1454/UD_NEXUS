"use client";
// Khối "Đội đang tìm thành viên" đặt ở cột phải trang Chi tiết cuộc thi ngay dưới nút Đăng ký ghép đội.
// - Khi đã đóng đăng ký (!isOpen): tự chốt và làm xám vùng kèm biểu tượng khóa, không gọi API.
// - Khi đang mở: Khách chỉ thấy số lượng + nút đăng nhập (giữ riêng tư T-423, không gọi API-183 gây 401);
//   Sinh viên xem danh sách gọn các đội đang tuyển và lối tắt xuống bảng lọc đầy đủ ở cột trái.
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useId, useState } from "react";

import { DROP_AXIS_LABELS } from "@/components/drop/registration-model";
import { Button, Icon, LoadingSkeleton } from "@/components/ui";
import {
  EMPTY_RECRUITMENT_FILTERS,
  listTeamRecruitments,
  type RecruitingTeam,
} from "@/lib/teams/recruitment-client";

import type { ViewerCtaState } from "./competition-detail-view";

export interface CompetitionRecruitingAsideProps {
  readonly competitionId: string;
  readonly isOpen: boolean;
  readonly viewerState: ViewerCtaState;
  /** Bỏ trống khi máy chủ chưa đếm được; không coi là 0 để khỏi báo sai "chưa có đội". */
  readonly initialOpenCount?: number;
  readonly onRequestLogin: () => void;
}

const COMPACT_PAGE_SIZE = 4;

type FetchState =
  | { readonly kind: "loading" }
  | { readonly kind: "error" }
  | { readonly kind: "ready"; readonly items: readonly RecruitingTeam[]; readonly total: number };

export function CompetitionRecruitingAside({
  competitionId,
  isOpen,
  viewerState,
  initialOpenCount,
  onRequestLogin,
}: CompetitionRecruitingAsideProps) {
  const headingId = useId();
  const isStudent = viewerState === "eligible-student";
  const [fetchState, setFetchState] = useState<FetchState>({ kind: "loading" });

  useEffect(() => {
    if (!isOpen || !isStudent) return;
    const controller = new AbortController();
    listTeamRecruitments(
      { ...EMPTY_RECRUITMENT_FILTERS, competitionId },
      1,
      COMPACT_PAGE_SIZE,
      controller.signal,
    ).then(
      (page) => {
        if (controller.signal.aborted) return;
        setFetchState({ kind: "ready", items: page.data, total: page.meta.total });
      },
      () => {
        if (!controller.signal.aborted) setFetchState({ kind: "error" });
      },
    );
    return () => controller.abort();
  }, [competitionId, isOpen, isStudent]);

  const recruitingHref =
    `/teams/recruiting?competition=${encodeURIComponent(competitionId)}` as Route;

  if (!isOpen) {
    return (
      <section
        aria-labelledby={headingId}
        data-testid="recruiting-aside-closed"
        className="flex flex-col gap-2 rounded-xl border border-border bg-surface-sunken/80 p-3.5 text-muted"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id={headingId}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted"
          >
            <Icon name="lock" className="size-4 shrink-0" />
            <span>Đội đang tìm thành viên</span>
          </h2>
          <span className="rounded-sm bg-border/70 px-2 py-0.5 text-xs font-medium text-muted">
            Đã chốt
          </span>
        </div>
        <p className="text-xs leading-relaxed text-muted">Không còn nhận đơn xin vào đội.</p>
      </section>
    );
  }

  const count = initialOpenCount ?? 0;
  const countText =
    initialOpenCount === undefined
      ? "Chưa tải được số đội đang tuyển."
      : count > 0
        ? `${count} đội đang tuyển thành viên.`
        : "Chưa có đội nào đăng tin tuyển.";

  return (
    <section
      aria-labelledby={headingId}
      data-testid="recruiting-aside-open"
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={headingId} className="text-sm font-semibold text-text">
          Đội đang tìm thành viên
        </h2>
        {isStudent && fetchState.kind === "ready" && fetchState.total > 0 && (
          <span className="rounded-sm bg-primary-subtle px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">
            {fetchState.total}
          </span>
        )}
        {!isStudent && count > 0 && (
          <span className="rounded-sm bg-primary-subtle px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">
            {count}
          </span>
        )}
      </div>

      {isStudent ? (
        fetchState.kind === "loading" ? (
          <LoadingSkeleton variant="lines" count={2} label="Đang tải đội đang tìm thành viên" />
        ) : fetchState.kind === "error" ? (
          <p className="text-xs text-muted">
            Chưa tải được danh sách đội. Bạn có thể xem tại mục Đội đang tuyển bên dưới.
          </p>
        ) : fetchState.items.length === 0 ? (
          <p className="text-xs leading-relaxed text-muted">
            Hiện chưa có đội nào đăng tin tuyển. Bạn có thể tự lập đội hoặc đăng ký Phiên ghép đội.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {fetchState.items.map((item) => (
              <li
                key={item.recruitmentId}
                className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0"
              >
                <span className="truncate text-sm font-semibold text-text">{item.teamName}</span>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  <span className="rounded-sm bg-primary-subtle px-1.5 py-0.5 font-medium text-primary-hover">
                    {DROP_AXIS_LABELS[item.neededAxis] ?? item.neededAxis}
                  </span>
                  <span className="tabular-nums">
                    Cần {item.slots} · {item.memberCount}/{item.maxTeamSize} người
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )
      ) : (
        <div className="flex flex-col gap-2.5">
          <p className="text-xs leading-relaxed text-muted">{countText}</p>
          {/* Trang /teams/recruiting chỉ mở cho sinh viên, nên vai trò khác không có liên kết. */}
          {viewerState === "guest" && (
            <Button variant="secondary" size="sm" className="w-full" onClick={onRequestLogin}>
              Đăng nhập để xem đội
            </Button>
          )}
        </div>
      )}

      {isStudent && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
          <a
            href="#recruiting-teams-heading"
            className="inline-flex min-h-target items-center pointer-coarse:min-h-touch font-medium text-primary underline-offset-4 hover:underline"
          >
            Xem &amp; lọc chi tiết
          </a>
          <Link
            href={recruitingHref}
            className="inline-flex min-h-target items-center pointer-coarse:min-h-touch font-medium text-muted underline-offset-4 hover:text-primary hover:underline"
          >
            Mở trang tuyển
          </Link>
        </div>
      )}
    </section>
  );
}
