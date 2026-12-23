"use client";
// Đơn xin vào đội trong Không gian đội (SC-09, U06, T-426): Trưởng nhóm nhận hoặc từ chối.
import { useEffect, useState } from "react";

import { PaginationControls } from "@/components/portal/pagination-controls";
import { Button, ConfirmDialog, ErrorAlert, LoadingSkeleton } from "@/components/ui";
import {
  decideTeamApplication,
  listReceivedApplications,
  type ApplicationDecision,
  type ReceivedApplication,
  type TeamApplicationPage,
} from "@/lib/teams/application-client";
import { applicationProblem, type ApplicationProblem } from "@/lib/teams/application-model";
import { describeVerificationBadge, formatVietnamDateTime } from "@/lib/teams/view-models";
import { pageParam, parsePageParam, replaceUrlParams } from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

const PAGE_SIZE = 5;

const DECISION_COPY = {
  ACCEPT: {
    title: (name: string) => `Nhận ${name} vào đội?`,
    description:
      "Người này vào đội ngay và các đơn đang chờ khác của họ trong cuộc thi này tự hủy.",
    confirmLabel: "Nhận vào đội",
    done: (name: string) => `${name} đã vào đội.`,
  },
  REJECT: {
    title: (name: string) => `Từ chối đơn của ${name}?`,
    description: "Người này nhận thông báo và không gửi lại đơn cho tin tuyển hiện tại được.",
    confirmLabel: "Từ chối đơn",
    done: (name: string) => `Đã từ chối đơn của ${name}.`,
  },
} as const satisfies Record<ApplicationDecision, object>;

interface PendingDecision {
  readonly application: ReceivedApplication;
  readonly decision: ApplicationDecision;
}

export function TeamApplicationsPanel({
  teamId,
  onAccepted,
}: {
  readonly teamId: string;
  readonly onAccepted: () => void;
}) {
  const page = parsePageParam(useUrlParams()("applicationPage"));
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<TeamApplicationPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadProblem, setLoadProblem] = useState<ApplicationProblem | null>(null);
  const [pending, setPending] = useState<PendingDecision | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<ApplicationProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    listReceivedApplications(teamId, page, PAGE_SIZE, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        // Trả lời hết đơn ở trang cuối thì lùi về trang còn đơn.
        if (result.data.length === 0 && page > 1) {
          replaceUrlParams({ applicationPage: pageParam(result.meta.totalPages) });
          return;
        }
        setData(result);
        setLoadProblem(null);
        setLoading(false);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadProblem(applicationProblem(error, "Không tải được đơn gửi vào đội."));
        setLoading(false);
      },
    );
    return () => controller.abort();
  }, [teamId, page, attempt]);

  function reload() {
    setLoading(true);
    setAttempt((value) => value + 1);
  }

  function ask(application: ReceivedApplication, decision: ApplicationDecision) {
    setNotice(null);
    setProblem(null);
    setPending({ application, decision });
  }

  async function decide({ application, decision }: PendingDecision) {
    if (saving) return;
    setSaving(true);
    setProblem(null);
    try {
      await decideTeamApplication(application.applicationId, decision);
      setPending(null);
      setNotice(DECISION_COPY[decision].done(application.applicant.fullName));
      reload();
      if (decision === "ACCEPT") onAccepted();
    } catch (error) {
      setProblem(applicationProblem(error, "Chưa lưu được câu trả lời."));
      // Đơn có thể đã rút hoặc tự hủy; tải lại để danh sách phía sau đúng hiện trạng.
      reload();
    } finally {
      setSaving(false);
    }
  }

  const copy = pending === null ? null : DECISION_COPY[pending.decision];
  const total = data?.meta.total ?? 0;

  return (
    <section
      aria-labelledby="team-applications-heading"
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
    >
      <h2 id="team-applications-heading" className="text-lg text-text">
        Đơn xin vào đội{total > 0 && ` (${total})`}
      </h2>
      {notice !== null && (
        <p role="status" className="rounded-md bg-success-subtle px-3 py-2 text-sm text-success">
          {notice}
        </p>
      )}
      {loadProblem !== null ? (
        <ErrorAlert message={loadProblem.message} hint={loadProblem.hint} onRetry={reload} />
      ) : data === null ? (
        <LoadingSkeleton variant="lines" count={2} label="Đang tải đơn gửi vào đội" />
      ) : data.data.length === 0 ? (
        <p className="text-sm text-muted">Chưa có đơn nào chờ trả lời.</p>
      ) : (
        <ul aria-busy={loading} className="flex flex-col divide-y divide-border">
          {data.data.map((application) => (
            <ApplicationRow
              key={application.applicationId}
              application={application}
              onDecide={(decision) => ask(application, decision)}
            />
          ))}
        </ul>
      )}
      {data !== null && (
        <PaginationControls
          meta={data.meta}
          ariaLabel="Phân trang đơn xin vào đội"
          itemLabel="đơn"
          loading={loading}
          onPageChange={(next) => {
            setLoading(true);
            replaceUrlParams({ applicationPage: pageParam(next) });
          }}
        />
      )}
      <ConfirmDialog
        open={pending !== null}
        onClose={() => {
          if (!saving) setPending(null);
        }}
        onConfirm={() => {
          if (pending !== null) void decide(pending);
        }}
        title={copy?.title(pending!.application.applicant.fullName) ?? ""}
        description={copy?.description ?? ""}
        confirmLabel={copy?.confirmLabel ?? "Nhận vào đội"}
        loading={saving}
      >
        {problem !== null && <ErrorAlert message={problem.message} hint={problem.hint} />}
      </ConfirmDialog>
    </section>
  );
}

function ApplicationRow({
  application,
  onDecide,
}: {
  readonly application: ReceivedApplication;
  readonly onDecide: (decision: ApplicationDecision) => void;
}) {
  const { applicant, message } = application;
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-semibold break-words text-text">{applicant.fullName}</span>
        <span className="text-sm text-muted">
          {applicant.university?.name ?? "Chưa có trường"} ·{" "}
          {describeVerificationBadge(applicant.verificationStatus).label}
        </span>
        <span className="text-sm text-muted">
          Gửi lúc {formatVietnamDateTime(application.createdAt)}
        </span>
      </div>
      <p className="text-sm break-words whitespace-pre-line text-text">
        {message ?? <span className="text-muted">Không có lời giới thiệu.</span>}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button
          size="sm"
          aria-label={`Nhận ${applicant.fullName}`}
          onClick={() => onDecide("ACCEPT")}
        >
          Nhận…
        </Button>
        <Button
          size="sm"
          variant="secondary"
          aria-label={`Từ chối ${applicant.fullName}`}
          onClick={() => onDecide("REJECT")}
        >
          Từ chối…
        </Button>
      </div>
    </li>
  );
}
