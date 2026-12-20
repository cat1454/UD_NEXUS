import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { JudgeAssignmentsView } from "@/components/judging/judge-assignments-view";
import { LoadingSkeleton } from "@/components/ui";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Bài dự thi được phân công" };

export default async function JudgeAssignmentsPage() {
  const shell = await getShellContext();
  if (shell === null || shell.viewer.suspended || !shell.viewer.judge) notFound();

  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <LoadingSkeleton
            variant="table"
            count={4}
            label="Đang tải danh sách bài được phân công"
          />
        </div>
      }
    >
      <JudgeAssignmentsView />
    </Suspense>
  );
}
