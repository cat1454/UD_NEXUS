import type { Route } from "next";

import { NotFoundState } from "@/components/ui";

export default function CompetitionDetailNotFound() {
  return (
    <NotFoundState
      headingLevel={1}
      title="Không tìm thấy nội dung"
      description="Cuộc thi không tồn tại, đã bị gỡ hoặc bạn không có quyền xem bản nháp."
      backHref={"/competitions" as Route}
      backLabel="Quay lại danh sách cuộc thi"
    />
  );
}
