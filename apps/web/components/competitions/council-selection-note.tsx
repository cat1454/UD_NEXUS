import { cx } from "@/components/ui/cx";

/** Phương thức xét chọn (J06, ADR-40), dùng ở trang chi tiết cuộc thi (SC-02) và form tạo đội. */
export function CouncilSelectionNote({ className }: { readonly className?: string }) {
  return (
    <p className={cx("text-sm text-muted", className)}>
      Ở mỗi vòng, Hội đồng xét chọn theo điểm và tiêu chí đã công bố. Hội đồng có thể chọn đội xếp
      sau thay đội xếp trước nếu ghi rõ lý do. Trưởng BGK xác nhận trước khi BTC công bố.
    </p>
  );
}
