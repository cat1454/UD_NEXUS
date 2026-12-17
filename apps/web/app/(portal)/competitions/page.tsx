import type { Metadata } from "next";
import { Suspense } from "react";

import { CompetitionPortal } from "@/components/competitions/competition-portal";
import { LoadingSkeleton } from "@/components/ui/states";

export const metadata: Metadata = {
  title: "Cổng thông tin cuộc thi · UD_NEXUS",
  description:
    "Tra cứu các cuộc thi đổi mới sáng tạo, hackathon và khởi nghiệp liên trường Đại học Đà Nẵng.",
};

export default function CompetitionsPage() {
  const initialServerTime = new Date().toISOString();

  return (
    <Suspense
      fallback={
        <LoadingSkeleton variant="card" count={3} label="Đang tải cổng thông tin cuộc thi" />
      }
    >
      <CompetitionPortal initialServerTime={initialServerTime} />
    </Suspense>
  );
}
