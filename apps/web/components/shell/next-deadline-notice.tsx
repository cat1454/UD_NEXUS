"use client";

import Link from "next/link";

import { formatDateTimeGmt7 } from "@/components/competitions/portal-model";

import { useOpenCompetitions } from "./open-competitions";

/**
 * Dòng nhắc dưới nút ở hero: cuộc thi có hạn đăng ký gần nhất, lấy từ API-16. Không có cuộc thi đang
 * mở hoặc chưa tải được thì không hiện gì, để không đưa ra thông tin chưa chắc.
 */
export function NextDeadlineNotice() {
  const state = useOpenCompetitions();
  const next = state?.kind === "ready" ? state.items[0] : undefined;
  if (!next) return null;
  const deadline = formatDateTimeGmt7(next.registrationDeadline);

  return (
    <p className="mt-5 flex max-w-md items-start gap-2.5 rounded-xl border border-border bg-surface/80 px-4 py-3 text-sm shadow-sm">
      <span aria-hidden="true" className="relative mt-1.5 flex size-2.5 shrink-0">
        <span className="absolute inline-flex size-full rounded-full bg-success opacity-60 motion-safe:animate-ping" />
        <span className="relative inline-flex size-2.5 rounded-full bg-success" />
      </span>
      <span>
        <span className="font-semibold text-success">Đang mở đăng ký: </span>
        <Link
          href={{ pathname: `/competitions/${next.slug}` }}
          prefetch={false}
          className="font-medium text-text underline underline-offset-4 hover:text-primary"
        >
          {next.title}
        </Link>
        {deadline && <span className="text-muted">. Hạn {deadline}.</span>}
      </span>
    </p>
  );
}
