import { cx } from "@/components/ui/cx";

/** Phương thức xét chọn (J06, ADR-40), dùng ở trang chi tiết cuộc thi (SC-02) và form tạo đội. */
export function CouncilSelectionNote({ className }: { readonly className?: string }) {
  return (
    <p className={cx("text-sm text-muted", className)}>
      Ở mỗi vòng, Hội đồng chấm xét theo điểm và tiêu chí đã công bố. Đội xếp sau vẫn có thể được
      chọn nếu Hội đồng chấm ghi rõ lý do. Trưởng Ban giám khảo xác nhận trước khi Ban tổ chức công
      bố.
    </p>
  );
}
