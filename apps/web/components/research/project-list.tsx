"use client";
// Danh sách đề tài có tải, lỗi, trống và phân trang, dùng cho SC-42, SC-44 và SC-45 (T-164).
import type { Route } from "next";
import { useEffect, useState, type ReactNode } from "react";

import { PaginationControls } from "@/components/portal/pagination-controls";
import { Card, ErrorAlert, LoadingSkeleton } from "@/components/ui";
import {
  listResearchProjects,
  type ResearchPage,
  type ResearchProjectListItem,
} from "@/lib/research/api-client";
import { RESEARCH_ROLE_LABELS } from "@/lib/research/view-model";
import { formatVietnamDateTime } from "@/lib/teams/view-models";
import { pageParam, parsePageParam, replaceUrlParams } from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import { ResearchBadge, toProblem, type Problem } from "./parts";

const PAGE_SIZE = 10;

interface ProjectListProps {
  readonly status: string;
  readonly role: string;
  readonly empty: ReactNode;
}

/** Đổi bộ lọc bằng `key` ở nơi gọi để trang và dữ liệu cũ được bỏ cùng lúc. */
export function ProjectList({ status, role, empty }: ProjectListProps) {
  const page = parsePageParam(useUrlParams()("page"));
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ResearchPage<ResearchProjectListItem> | null>(null);
  const [error, setError] = useState<Problem | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    listResearchProjects({ status, role, page, size: PAGE_SIZE }, controller.signal).then(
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
  }, [status, role, page, attempt]);

  if (error !== null) {
    return (
      <ErrorAlert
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
    return <LoadingSkeleton variant="card" count={2} label="Đang tải danh sách đề tài" />;
  }
  if (result.data.length === 0) return empty;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <ul className="flex flex-col gap-4">
        {result.data.map((project) => (
          <li key={project.id}>
            <ProjectCard project={project} />
          </li>
        ))}
      </ul>
      <PaginationControls
        meta={result.meta}
        ariaLabel="Phân trang đề tài"
        itemLabel="đề tài"
        loading={false}
        onPageChange={(next) => replaceUrlParams({ page: pageParam(next) })}
      />
    </div>
  );
}

function ProjectCard({ project }: { readonly project: ResearchProjectListItem }) {
  return (
    <Card
      headingLevel={3}
      title={project.title}
      href={`/research/${project.id}` as Route}
      footer={`${project.myRoles.map((role) => RESEARCH_ROLE_LABELS[role]).join(", ")} · Cập nhật ${formatVietnamDateTime(project.updatedAt)}`}
    >
      <ResearchBadge project={project} />
      <p className="text-muted">
        Chủ nhiệm: {project.leadName} · Giảng viên hướng dẫn: {project.advisorName ?? "chưa chọn"} ·
        Đơn vị: {project.unitName ?? "chưa chọn"}
      </p>
    </Card>
  );
}
