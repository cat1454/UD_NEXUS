import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LinkCheckStatusBadge, describeLinkCheckStatus } from "./mentor-booking-detail-view";

describe("LinkCheckStatusBadge", () => {
  it("hiển thị nhãn tiếng Việt cho PUBLIC_OK thay vì mã thô", () => {
    const html = renderToStaticMarkup(<LinkCheckStatusBadge status="PUBLIC_OK" />);
    expect(html).not.toContain("PUBLIC_OK");
    expect(html).toContain("Công khai hợp lệ");
    expect(html).toContain("text-success");
  });

  it("ánh xạ đúng tone cho các mã trạng thái liên kết đã biết và mã lạ", () => {
    expect(describeLinkCheckStatus("PENDING")).toEqual({
      label: "Chưa kiểm tra công khai",
      tone: "muted",
    });
    expect(describeLinkCheckStatus("PRIVATE")).toEqual({
      label: "Đang hạn chế quyền xem",
      tone: "danger",
    });
    expect(describeLinkCheckStatus("BLOCKED_DOMAIN")).toEqual({
      label: "Tên miền chưa được phép",
      tone: "danger",
    });
    expect(describeLinkCheckStatus("UNREACHABLE")).toEqual({
      label: "Không truy cập được",
      tone: "warning",
    });
    expect(describeLinkCheckStatus("UNKNOWN_CODE")).toEqual({
      label: "Chưa xác định",
      tone: "muted",
    });

    const unknownHtml = renderToStaticMarkup(<LinkCheckStatusBadge status="UNKNOWN_CODE" />);
    expect(unknownHtml).not.toContain("UNKNOWN_CODE");
    expect(unknownHtml).toContain("Chưa xác định");
  });
});
