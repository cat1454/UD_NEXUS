import type { ReactNode } from "react";
export default function CreationLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <aside
        className="mb-4 rounded-lg border border-border bg-surface p-4"
        aria-label="Quy tắc xét chọn"
      >
        <strong>Quy tắc xét chọn ở mọi vòng</strong>
        <p>
          Hội đồng có thể chọn đội xếp sau nếu ghi rõ lý do. Điểm và thứ hạng giữ nguyên. Trưởng BGK
          xác nhận trước khi BTC công bố. Vòng giữa xét đi tiếp, vòng cuối xét giải. Hãy ghi quy tắc
          này trong thể lệ.
        </p>
      </aside>
      {children}
    </>
  );
}
