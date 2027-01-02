"use client";
// Khối dùng chung của các màn đề tài NCKH (SC-42 đến SC-46, T-164).
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { ActionError, ErrorAlert, LoadingSkeleton, StatusBadge } from "@/components/ui";
import {
  getResearchProject,
  type ResearchProjectDetail,
  type ResearchProjectListItem,
} from "@/lib/research/api-client";
import { projectHistory, researchBadge } from "@/lib/research/view-model";
import { isClientApiError } from "@/lib/teams/api-client";
import { formatVietnamDateTime } from "@/lib/teams/view-models";

export const SELECT_CLASS =
  "min-h-touch w-full rounded-md border border-border-control bg-surface px-3 text-base text-text focus:border-primary";
export const PANEL_CLASS =
  "flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm";
export const LINK_CLASS =
  "inline-flex min-h-touch w-fit items-center text-primary underline underline-offset-4 md:min-h-target";

export interface Problem {
  readonly message: string;
  readonly hint?: string;
  readonly errorCode?: string;
  readonly fields: Readonly<Record<string, string>>;
  /** Hồ sơ đã đổi ở nơi khác: màn hình cần tải lại dữ liệu mới. */
  readonly isConflict: boolean;
}

export function toProblem(error: unknown): Problem {
  if (!isClientApiError(error)) {
    return {
      message: "Chưa thực hiện được. Kiểm tra mạng rồi thử lại.",
      fields: {},
      isConflict: false,
    };
  }
  return {
    message: error.message,
    hint: error.hint,
    errorCode: error.errorCode,
    fields: Object.fromEntries(error.fieldErrors.map((issue) => [issue.field, issue.message])),
    isConflict: error.statusCode === 409,
  };
}

/** Chạy một thao tác ghi: khóa nút, giữ lỗi và tải lại hồ sơ khi trạng thái đã đổi. */
export function useAction(onStale: () => void) {
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    if (pending) return false;
    setPending(true);
    setProblem(null);
    try {
      await action();
      return true;
    } catch (error) {
      const next = toProblem(error);
      setProblem(next);
      if (next.isConflict) onStale();
      return false;
    } finally {
      setPending(false);
    }
  }

  return { pending, problem, run };
}

interface ProblemAlertProps {
  readonly problem: Problem | null;
  /** Trong hộp thoại, lỗi luôn nằm tại chỗ. */
  readonly inDialog?: boolean;
}

export function ProblemAlert({ problem, inDialog = false }: ProblemAlertProps) {
  if (problem === null) return null;
  if (inDialog) return <ErrorAlert message={problem.message} hint={problem.hint} />;
  return <ActionError error={problem} />;
}

export function Notice({ children }: { readonly children: ReactNode }) {
  return (
    <p role="status" className="rounded-md bg-success-subtle px-3 py-2 text-sm text-success">
      {children}
    </p>
  );
}

/** Nhắc một giới hạn đang có hiệu lực, khác với thông báo làm xong việc ở `Notice`. */
export function LimitNotice({ children }: { readonly children: ReactNode }) {
  return (
    <p className="rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning-strong">{children}</p>
  );
}

export function useProject(projectId: string) {
  const [project, setProject] = useState<ResearchProjectDetail | null>(null);
  const [error, setError] = useState<Problem | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getResearchProject(projectId, controller.signal).then(
      (next) => {
        if (controller.signal.aborted) return;
        setProject(next);
        setError(null);
      },
      (cause: unknown) => {
        if (!controller.signal.aborted) setError(toProblem(cause));
      },
    );
    return () => controller.abort();
  }, [projectId, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return { project, error, reload };
}

/** Trạng thái tải của một hồ sơ; có dữ liệu thì dựng `children`. */
export function ProjectLoader({
  state,
  children,
}: {
  readonly state: ReturnType<typeof useProject>;
  readonly children: (project: ResearchProjectDetail) => ReactNode;
}) {
  if (state.project !== null) return children(state.project);
  if (state.error !== null) {
    return (
      <ErrorAlert
        title="Không mở được đề tài"
        message={state.error.message}
        hint={state.error.hint}
        onRetry={state.reload}
      />
    );
  }
  return <LoadingSkeleton variant="card" count={2} label="Đang tải hồ sơ đề tài" />;
}

export function ResearchBadge({
  project,
}: {
  readonly project: Pick<ResearchProjectListItem, "status" | "outcome">;
}) {
  return <StatusBadge {...researchBadge(project.status, project.outcome)} />;
}

export function ProjectHeader({
  project,
  back,
}: {
  readonly project: ResearchProjectDetail;
  readonly back: { readonly href: string; readonly label: string };
}) {
  const university = project.lead.universityName;
  return (
    <header className="flex min-w-0 flex-col items-start gap-2">
      <Link href={{ pathname: back.href }} className={LINK_CLASS}>
        <span aria-hidden="true">←&nbsp;</span>
        {back.label}
      </Link>
      <ResearchBadge
        project={{ status: project.status, outcome: project.acceptance?.outcome ?? null }}
      />
      <h1 className="max-w-full text-2xl break-words text-text">{project.title}</h1>
      <p className="text-muted">
        Chủ nhiệm: {project.lead.displayName}
        {university !== null && ` (${university})`} · Giảng viên hướng dẫn:{" "}
        {project.advisor?.displayName ?? "chưa chọn"} · Đơn vị chủ trì:{" "}
        {project.unit?.name ?? "chưa chọn"}
      </p>
    </header>
  );
}

export function ProposalDetails({ project }: { readonly project: ResearchProjectDetail }) {
  const rows = [
    ["Tóm tắt", project.summary],
    ["Câu hỏi nghiên cứu", project.question],
    ["Mục tiêu", project.objective],
    ["Phương pháp", project.method],
  ] as const;
  return (
    <dl className="flex min-w-0 flex-col gap-4">
      {rows.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-1">
          <dt className="text-sm font-medium text-muted">{label}</dt>
          <dd className="max-w-prose break-words whitespace-pre-line text-text">
            {value?.trim() ? value : "Chưa điền"}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ProjectHistory({ project }: { readonly project: ResearchProjectDetail }) {
  const entries = projectHistory(project);
  if (entries.length === 0) return <p className="text-muted">Chưa có lần xét duyệt nào.</p>;
  return (
    <ol className="flex flex-col gap-4">
      {entries.map((entry) => (
        <li
          key={entry.key}
          className="flex flex-col gap-1 border-b border-border pb-4 last:border-0 last:pb-0"
        >
          <span className="font-medium text-text">{entry.title}</span>
          <span className="text-sm text-muted">
            {entry.actorName} · <time dateTime={entry.at}>{formatVietnamDateTime(entry.at)}</time>
          </span>
          {entry.detail !== null && (
            <p className="break-words whitespace-pre-line text-text">{entry.detail}</p>
          )}
        </li>
      ))}
    </ol>
  );
}

const MEMBER_LABELS = {
  PENDING: "Đang chờ trả lời",
  ACCEPTED: "Đã nhận lời",
  DECLINED: "Đã từ chối",
  EXPIRED: "Lời mời hết hạn",
} as const;

export function MemberList({ project }: { readonly project: ResearchProjectDetail }) {
  if (project.members.length === 0) return <p className="text-muted">Chưa có cộng sự.</p>;
  return (
    <ul className="flex flex-col gap-3">
      {project.members.map((member) => (
        <li key={member.userId} className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 break-words text-text">
            {member.displayName}
            {member.universityName !== null && (
              <span className="text-muted"> · {member.universityName}</span>
            )}
          </span>
          <StatusBadge
            status={member.status === "DECLINED" ? "CANCELLED" : member.status}
            label={MEMBER_LABELS[member.status]}
          />
        </li>
      ))}
    </ul>
  );
}

export function Panel({
  id,
  title,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={PANEL_CLASS}>
      <h2 id={id} className="text-lg text-text">
        {title}
      </h2>
      {children}
    </section>
  );
}
