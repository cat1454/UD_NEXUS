import type { ReactNode } from "react";

import { Icon } from "@/components/ui";

/** Chỉ nhắc, không bắt buộc: Chủ trì duy nhất vắng mặt thì không ai phát hành hay công bố được (ADR-44). */
export function BackupLeadNotice({ children }: { readonly children?: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-md bg-warning-subtle px-4 py-3 text-warning">
      <Icon name="alert" className="mt-1" />
      <span>
        Cuộc thi chỉ có một Chủ trì. Nên có thêm Chủ trì dự phòng để phát hành và công bố kết quả
        khi người này vắng mặt.{children}
      </span>
    </p>
  );
}
