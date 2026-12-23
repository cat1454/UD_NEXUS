import type { Metadata } from "next";
import { Suspense } from "react";

import { CompetitionPortal } from "@/components/competitions/competition-portal";
import { LoadingSkeleton } from "@/components/ui/states";
import { publicPageMetadata } from "@/lib/seo";
import { getViewer } from "@/lib/shell/current";

export function generateMetadata(): Metadata {
  return publicPageMetadata({
    path: "/competitions",
    title: "Cổng thông tin cuộc thi",
    description:
      "Tra cứu các cuộc thi đổi mới sáng tạo, hackathon và khởi nghiệp của Đại học Đà Nẵng.",
  });
}

export default async function CompetitionsPage() {
  const initialServerTime = new Date().toISOString();
  const isGuest = (await getViewer()) === null;

  return (
    <Suspense
      fallback={
        <LoadingSkeleton variant="card" count={3} label="Đang tải cổng thông tin cuộc thi" />
      }
    >
      <CompetitionPortal initialServerTime={initialServerTime} isGuest={isGuest} />
    </Suspense>
  );
}
