"use client";
// Đơn vào đội của tôi ở /teams (U06, T-426): theo dõi trạng thái và rút đơn đang chờ.
import Link from "next/link";
import { useEffect, useState } from "react";

import { PaginationControls } from "@/components/portal/pagination-controls";
import { Button, ConfirmDialog, ErrorAlert, StatusBadge } from "@/components/ui";
import {
  listMyApplications,
  withdrawTeamApplication,
  type MyApplication,
  type MyApplicationPage,
} from "@/lib/teams/application-client";
import {
  MY_APPLICATION_LABELS,
  applicationNextStep,
  applicationProblem,
  type ApplicationProblem,
} from "@/lib/teams/application-model";
import { formatVietnamDateTime } from "@/lib/teams/view-models";
import { pageParam, parsePageParam, replaceUrlParams } from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

const PAGE_SIZE = 5;

export function MyApplications() {
  const page = parsePageParam(useUrlParams()("applicationPage"));
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<MyApplicationPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadProblem, setLoadProblem] = useState<ApplicationProblem | null>(null);
  const [withdrawing, setWithdrawing] = useState<MyApplication | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<ApplicationProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    listMyApplications(page, PAGE_SIZE, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setLoadProblem(null);
        setLoading(false);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadProblem(applicationProblem(error, "Không tải được đơn của bạn."));
        setLoading(false);
      },
    );
    return () => controller.abort();
  }, [page, attempt]);

  function reload() {
    setLoading(true);
    setAttempt((value) => value + 1);
  }

  async function withdraw(application: MyApplication) {
    if (saving) return;
    setSaving(true);
    setProblem(null);
    try {
      await withdrawTeamApplication(application.applicationId);
      setWithdrawing(null);
      setNotice(`Đã rút đơn vào ${application.teamName}.`);
      reload();
    } catch (error) {
      setProblem(applicationProblem(error, "Chưa rút được đơn."));
      // Đơn có thể vừa được trả lời; tải lại để trạng thái phía sau đúng hiện trạng.
      reload();
    } finally {
      setSaving(false);
    }
  }

  // Chưa gửi đơn nào thì không chiếm chỗ; lối tìm đội đã có ở đầu trang.
  if (loadProblem === null && (data === null || data.meta.total === 0)) return null;

  return (
    <section
      id="don-vao-doi"
      aria-labelledby="my-applications-heading"
      className="flex scroll-mt-20 flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
    >
      <h2 id="my-applications-heading" className="text-lg font-semibold text-text">
        Đơn vào đội của tôi
      </h2>
      {notice !== null && (
        <p role="status" className="rounded-md bg-success-subtle px-3 py-2 text-sm text-success">
          {notice}
        </p>
      )}
      {loadProblem !== null ? (
        <ErrorAlert message={loadProblem.message} hint={loadProblem.hint} onRetry={reload} />
      ) : (
        <ul aria-busy={loading} className="flex flex-col divide-y divide-border">
          {data!.data.map((application) => (
            <MyApplicationRow
              key={application.applicationId}
              application={application}
              onWithdraw={() => {
                setNotice(null);
                setProblem(null);
                setWithdrawing(application);
              }}
            />
          ))}
        </ul>
      )}
      {data !== null && (
        <PaginationControls
          meta={data.meta}
          ariaLabel="Phân trang đơn vào đội"
          itemLabel="đơn"
          loading={loading}
          onPageChange={(next) => {
            setLoading(true);
            replaceUrlParams({ applicationPage: pageParam(next) });
          }}
        />
      )}
      <ConfirmDialog
        open={withdrawing !== null}
        onClose={() => {
          if (!saving) setWithdrawing(null);
        }}
        onConfirm={() => {
          if (withdrawing !== null) void withdraw(withdrawing);
        }}
        title={`Rút đơn vào ${withdrawing?.teamName ?? "đội"}?`}
        description="Trưởng nhóm sẽ không còn thấy đơn này. Bạn gửi lại được khi đội còn nhận đơn."
        confirmLabel="Rút đơn"
        loading={saving}
      >
        {problem !== null && <ErrorAlert message={problem.message} hint={problem.hint} />}
      </ConfirmDialog>
    </section>
  );
}

function MyApplicationRow({
  application,
  onWithdraw,
}: {
  readonly application: MyApplication;
  readonly onWithdraw: () => void;
}) {
  const { status, teamName, competition } = application;
  const nextStep = applicationNextStep(status);
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold break-words text-text">{teamName}</span>
          <StatusBadge status={status} label={MY_APPLICATION_LABELS[status]} />
        </div>
        <Link
          href={{ pathname: `/competitions/${competition.slug}` }}
          className="inline-flex min-h-touch w-fit items-center text-sm text-primary underline underline-offset-4 md:min-h-target"
        >
          {competition.title}
        </Link>
        <p className="text-sm text-muted">
          Gửi lúc {formatVietnamDateTime(application.createdAt)}.
          {nextStep !== null && ` ${nextStep}`}
        </p>
      </div>
      {status === "PENDING" && (
        <Button
          size="sm"
          variant="secondary"
          className="shrink-0"
          aria-label={`Rút đơn vào ${teamName}`}
          onClick={onWithdraw}
        >
          Rút đơn…
        </Button>
      )}
    </li>
  );
}
