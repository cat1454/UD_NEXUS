// Khung xương tải trang Chi tiết cuộc thi (SC-02, T-042), khớp bố cục 5 khối nội dung chính.
import { LoadingSkeleton } from "@/components/ui";

export function CompetitionDetailSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="flex flex-col gap-6">
      <span className="sr-only">Đang tải chi tiết cuộc thi</span>

      {/* Khối đầu trang */}
      <div
        aria-hidden="true"
        className="flex flex-col gap-5 rounded-xl bg-hero px-5 py-6 sm:px-8 sm:py-7 lg:flex-row lg:items-center lg:justify-between lg:gap-8"
      >
        <div className="flex flex-1 flex-col gap-3">
          <div className="h-5 w-40 rounded-sm bg-surface-sunken" />
          <div className="h-8 w-3/4 max-w-xl rounded-md bg-surface-sunken" />
          <div className="h-4 w-1/2 max-w-md rounded-sm bg-surface-sunken" />
        </div>
        <div className="flex flex-col gap-3 sm:flex-row lg:shrink-0">
          <div className="h-11 w-full rounded-lg bg-surface-sunken sm:w-32" />
          <div className="h-11 w-full rounded-lg bg-surface-sunken sm:w-40" />
        </div>
      </div>

      {/* Khối 1: Bảng tóm lược 4 hạng mục */}
      <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <LoadingSkeleton variant="card" count={1} label="Đang tải hạn đăng ký" />
        <LoadingSkeleton variant="card" count={1} label="Đang tải quy mô đội" />
        <LoadingSkeleton variant="card" count={1} label="Đang tải yêu cầu liên trường" />
        <LoadingSkeleton variant="card" count={1} label="Đang tải đơn vị tổ chức" />
      </div>

      {/* Khối 2: Dòng thời gian vòng thi ngang */}
      <LoadingSkeleton variant="lines" count={3} label="Đang tải dòng thời gian vòng thi" />

      {/* Khối 3 & 4: Thể lệ PDF + Lịch Phiên ghép đội */}
      <div className="flex flex-col gap-6">
        <LoadingSkeleton variant="lines" count={4} label="Đang tải thể lệ cuộc thi" />
        <LoadingSkeleton variant="table" count={2} label="Đang tải lịch Phiên ghép đội" />
      </div>
    </div>
  );
}
