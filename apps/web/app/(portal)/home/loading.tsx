import { LoadingSkeleton } from "@/components/ui";

export default function HomeLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <LoadingSkeleton variant="lines" count={2} label="Đang tải Trang chủ" />
      <div className="grid gap-6 lg:grid-cols-2">
        <LoadingSkeleton variant="card" count={2} label="Đang tải đội thi và hạn nộp" />
      </div>
      <LoadingSkeleton variant="card" count={3} label="Đang tải cuộc thi đang mở" />
    </div>
  );
}
