// Khung xương tải trang Chi tiết cuộc thi (SC-02, T-042), khớp bố cục banner + 2 cột editorial phẳng.
import { LoadingSkeleton } from "@/components/ui";

export function CompetitionDetailSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="flex min-w-0 flex-col gap-6 xl:-mt-8 xl:-mb-8 xl:min-h-[calc(100dvh-4rem)] xl:bg-surface xl:pt-8 xl:pb-8 xl:shadow-[0_0_0_100vmax_var(--color-surface)] xl:[clip-path:inset(0_-100vmax)]"
    >
      <span className="sr-only">Đang tải chi tiết cuộc thi</span>

      {/* Banner bìa cuộc thi */}
      <div
        aria-hidden="true"
        className="h-44 w-full animate-pulse rounded-2xl bg-surface-sunken motion-reduce:animate-none sm:h-56 lg:h-64"
      />

      {/* Tiêu đề & đơn vị tổ chức */}
      <div aria-hidden="true" className="flex flex-col gap-3">
        <div className="h-5 w-48 rounded-sm bg-surface-sunken" />
        <div className="h-8 w-2/3 max-w-xl rounded-md bg-surface-sunken" />
      </div>

      {/* Bố cục 2 cột */}
      <div
        aria-hidden="true"
        className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-10"
      >
        <div className="flex flex-col gap-8">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:items-end">
            <div className="h-40 rounded-xl bg-surface-sunken" />
            <div className="h-52 rounded-xl bg-surface-sunken" />
            <div className="h-36 rounded-xl bg-surface-sunken" />
          </div>
          <LoadingSkeleton variant="lines" count={3} label="Đang tải các giai đoạn thi" />
          <LoadingSkeleton variant="lines" count={4} label="Đang tải yêu cầu và thể lệ" />
        </div>
        <div className="flex flex-col gap-4 border-t border-border pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-7">
          <LoadingSkeleton variant="card" count={1} label="Đang tải hạn đăng ký" />
        </div>
      </div>
    </div>
  );
}
