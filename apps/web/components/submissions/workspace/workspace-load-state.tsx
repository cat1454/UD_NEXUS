// Các trạng thái trước khi mở được không gian soạn bài: đang tải, không tìm thấy, chưa mở và lỗi.
import Link from "next/link";

import { ErrorAlert, LoadingSkeleton, NotFoundState } from "@/components/ui";

import type { LoadState } from "./types";

interface WorkspaceLoadStateProps {
  readonly loadState: Exclude<LoadState, { readonly status: "ready" }>;
  readonly teamId: string;
  readonly roundId: string;
  readonly onRetry: () => void;
}

export function WorkspaceLoadState({
  loadState,
  teamId,
  roundId,
  onRetry,
}: WorkspaceLoadStateProps) {
  if (loadState.status === "loading") {
    return (
      <div className="space-y-6">
        <LoadingSkeleton variant="lines" count={3} label="Đang mở không gian soạn hồ sơ dự thi" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <LoadingSkeleton variant="lines" count={8} label="Đang tải nội dung hồ sơ" />
          <LoadingSkeleton variant="lines" count={4} label="Đang tải kiểm tra và phiên bản" />
        </div>
      </div>
    );
  }

  if (loadState.status === "not_found") {
    return (
      <NotFoundState
        title="Không tìm thấy hồ sơ dự thi"
        description="Hồ sơ không tồn tại hoặc bạn không phải thành viên đang hoạt động của đội thi này."
        action={
          <Link
            href={{ pathname: "/teams" }}
            className="inline-flex min-h-touch items-center rounded-md bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover"
          >
            Về danh sách đội thi
          </Link>
        }
      />
    );
  }

  if (loadState.status === "unavailable") {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <nav aria-label="Đường dẫn" className="text-sm text-muted">
          <Link
            href={{ pathname: `/teams/${loadState.team.teamId}` }}
            className="inline-flex min-h-touch items-center text-primary underline underline-offset-2 hover:text-primary-hover md:min-h-target"
          >
            ← Quay lại Không gian đội {loadState.team.name}
          </Link>
        </nav>
        <div className="space-y-4 rounded-lg border border-border bg-surface p-6 shadow-sm">
          <div className="space-y-1">
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">
              {loadState.team.competition.title}
            </p>
            <h1 className="text-2xl font-semibold text-text">Chưa thể mở soạn hồ sơ vòng này</h1>
          </div>
          <p className="text-base text-text">{loadState.message}</p>
          <p className="text-sm text-muted">{loadState.hint}</p>
          <div className="pt-1">
            <Link
              href={{ pathname: `/teams/${loadState.team.teamId}` }}
              className="inline-flex min-h-touch items-center rounded-md bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover"
            >
              Quay lại Không gian đội
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <ErrorAlert
        title="Không thể mở không gian soạn bài"
        message={loadState.message}
        hint={loadState.hint}
        correlationId={loadState.correlationId}
        onRetry={loadState.isUnauthenticated ? undefined : onRetry}
      />
      {loadState.isUnauthenticated && (
        <Link
          // Quay lại đúng trang soạn hồ sơ sau khi đăng nhập.
          href={{
            pathname: "/login",
            query: { returnTo: `/teams/${teamId}/submissions/${roundId}` },
          }}
          className="inline-flex min-h-touch items-center rounded-md bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover"
        >
          Đăng nhập lại
        </Link>
      )}
    </div>
  );
}
