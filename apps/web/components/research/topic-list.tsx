"use client";
// Danh sách đề tài gợi ý có tải, lỗi, trống và phân trang, dùng chung cho SC-52 và SC-53 (ADR-58).
import { useEffect, useState, type ReactNode } from "react";

import { PaginationControls } from "@/components/portal/pagination-controls";
import { ErrorAlert, LoadingSkeleton } from "@/components/ui";
import { pageParam, parsePageParam, replaceUrlParams } from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";
import type { ResearchPage } from "@/lib/research/api-client";
import {
  listResearchTopics,
  type ResearchTopicItem,
  type ResearchTopicScope,
} from "@/lib/research/topics-client";

import { toProblem, type Problem } from "./parts";

const PAGE_SIZE = 10;

/** Đổi phạm vi hoặc từ khóa bằng `key` ở nơi gọi để dữ liệu cũ được bỏ cùng lúc. */
export function TopicList({
  scope,
  q = "",
  version,
  empty,
  children,
}: {
  readonly scope: ResearchTopicScope;
  readonly q?: string;
  /** Tăng lên để tải lại sau khi ghi. */
  readonly version: number;
  readonly empty: ReactNode;
  readonly children: (topic: ResearchTopicItem) => ReactNode;
}) {
  const page = parsePageParam(useUrlParams()("page"));
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ResearchPage<ResearchTopicItem> | null>(null);
  const [error, setError] = useState<Problem | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    listResearchTopics({ scope, q, page, size: PAGE_SIZE }, controller.signal).then(
      (next) => {
        if (controller.signal.aborted) return;
        setResult(next);
        setError(null);
      },
      (cause: unknown) => {
        if (!controller.signal.aborted) setError(toProblem(cause));
      },
    );
    return () => controller.abort();
  }, [scope, q, page, version, attempt]);

  if (error !== null) {
    return (
      <ErrorAlert
        title="Không tải được đề tài gợi ý"
        message={error.message}
        hint={error.hint}
        onRetry={() => {
          setError(null);
          setAttempt((value) => value + 1);
        }}
      />
    );
  }
  if (result === null) {
    return <LoadingSkeleton variant="card" count={2} label="Đang tải đề tài gợi ý" />;
  }
  if (result.data.length === 0) return empty;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <ul className="flex flex-col gap-4">
        {result.data.map((topic) => (
          <li key={topic.id}>{children(topic)}</li>
        ))}
      </ul>
      <PaginationControls
        meta={result.meta}
        ariaLabel="Phân trang đề tài gợi ý"
        itemLabel="đề tài"
        loading={false}
        onPageChange={(next) => replaceUrlParams({ page: pageParam(next) })}
      />
    </div>
  );
}
