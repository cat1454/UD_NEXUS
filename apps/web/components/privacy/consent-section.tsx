"use client";
// Danh sách chấp thuận, thu hồi và đồng ý lại (SC-07, API-151, API-152, API-03).
import { CONSENT_POLICY_VERSION, type ConsentPurpose } from "@ud-nexus/core/auth";
import { useEffect, useState } from "react";

import { CONSENT_ITEMS, type ConsentItem } from "@/components/login/login-logic";
import { Button, ConfirmDialog, ErrorAlert, LoadingSkeleton, StatusBadge } from "@/components/ui";
import { requestPortalJson, type ApiProblem } from "@/lib/portal/api-client";
import { formatVietnamDateTime } from "@/lib/teams/view-models";

import {
  WITHDRAW_EFFECTS,
  consentStatuses,
  type ConsentStatus,
  type MyConsent,
} from "./privacy-model";

const API_PATH = "/api/v1/me/consents";
const GRANT_API_PATH = "/api/v1/auth/consents";

export function ConsentSection() {
  const [records, setRecords] = useState<readonly MyConsent[] | null>(null);
  const [loadProblem, setLoadProblem] = useState<ApiProblem | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [withdrawing, setWithdrawing] = useState<ConsentItem | null>(null);
  const [savingPurpose, setSavingPurpose] = useState<ConsentPurpose | null>(null);
  const [problem, setProblem] = useState<ApiProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;
    void requestPortalJson<readonly MyConsent[]>(API_PATH).then((result) => {
      if (!isCurrent) return;
      if (result.ok) setRecords(result.data);
      setLoadProblem(result.ok ? null : result.problem);
    });
    return () => {
      isCurrent = false;
    };
  }, [attempt]);

  async function change(item: ConsentItem, action: "GRANT" | "WITHDRAW") {
    if (savingPurpose !== null) return;
    setSavingPurpose(item.purpose);
    setProblem(null);
    setNotice(null);
    const result =
      action === "GRANT"
        ? await requestPortalJson(GRANT_API_PATH, {
            method: "POST",
            body: { purposes: [item.purpose], termsVersion: CONSENT_POLICY_VERSION },
          })
        : await requestPortalJson(`${API_PATH}/${item.purpose}`, { method: "DELETE" });
    setSavingPurpose(null);
    if (result.ok) {
      setWithdrawing(null);
      setNotice(`${action === "GRANT" ? "Đã đồng ý" : "Đã thu hồi"}: ${item.label}.`);
    } else {
      setProblem(result.problem);
    }
    setAttempt((value) => value + 1);
  }

  return (
    <section aria-labelledby="consents-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="consents-heading" className="text-xl">
          Chấp thuận của bạn
        </h2>
        <p className="text-muted">Mỗi mục đích được hỏi riêng. Thu hồi có hiệu lực ngay.</p>
      </div>
      {notice !== null && (
        <p role="status" className="rounded-md bg-success-subtle px-3 py-2 text-sm text-success">
          {notice}
        </p>
      )}
      {problem !== null && withdrawing === null && (
        <ErrorAlert message={problem.message} hint={problem.hint} />
      )}
      {records !== null ? (
        <ConsentList
          records={records}
          savingPurpose={savingPurpose}
          onGrant={(item) => void change(item, "GRANT")}
          onWithdraw={(item) => {
            setProblem(null);
            setNotice(null);
            setWithdrawing(item);
          }}
        />
      ) : loadProblem !== null ? (
        <ErrorAlert
          title="Không tải được danh sách chấp thuận"
          message={loadProblem.message}
          hint={loadProblem.hint}
          onRetry={() => setAttempt((value) => value + 1)}
        />
      ) : (
        <LoadingSkeleton variant="lines" count={3} label="Đang tải danh sách chấp thuận" />
      )}
      <ConfirmDialog
        open={withdrawing !== null}
        onClose={() => setWithdrawing(null)}
        onConfirm={() => {
          if (withdrawing !== null) void change(withdrawing, "WITHDRAW");
        }}
        title={`Thu hồi: ${withdrawing?.label ?? ""}?`}
        description={`${withdrawing === null ? "" : WITHDRAW_EFFECTS[withdrawing.purpose]} Bạn có thể đồng ý lại bất cứ lúc nào.`}
        confirmLabel="Thu hồi chấp thuận"
        loading={savingPurpose !== null}
      >
        {problem !== null && <ErrorAlert message={problem.message} hint={problem.hint} />}
      </ConfirmDialog>
    </section>
  );
}

function describeConsent(status: ConsentStatus): string | null {
  switch (status.kind) {
    case "ACTIVE":
      return `Đồng ý lúc ${formatVietnamDateTime(status.at)}`;
    case "WITHDRAWN":
      return `Thu hồi lúc ${formatVietnamDateTime(status.at)}`;
    case "NONE":
      return null;
  }
}

const BADGES = {
  ACTIVE: { status: "ACTIVE", label: "Đang đồng ý" },
  WITHDRAWN: { status: "WITHDRAWN", label: "Đã thu hồi" },
  NONE: { status: "INACTIVE", label: "Chưa đồng ý" },
} as const;

function ConsentList({
  records,
  savingPurpose,
  onGrant,
  onWithdraw,
}: {
  readonly records: readonly MyConsent[];
  readonly savingPurpose: ConsentPurpose | null;
  readonly onGrant: (item: ConsentItem) => void;
  readonly onWithdraw: (item: ConsentItem) => void;
}) {
  const statuses = consentStatuses(records);
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-surface px-5 shadow-sm">
      {CONSENT_ITEMS.map((item) => {
        const status = statuses[item.purpose];
        const detail = describeConsent(status);
        return (
          <li
            key={item.purpose}
            className="flex flex-col gap-3 py-5 sm:flex-row sm:items-start sm:justify-between sm:gap-6"
          >
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold">{item.label}</h3>
                <StatusBadge {...BADGES[status.kind]} />
              </div>
              <p className="text-sm text-muted">{item.description}</p>
              {detail !== null && <p className="text-sm text-muted">{detail}</p>}
            </div>
            {!item.required && (
              <Button
                size="sm"
                variant="secondary"
                className="shrink-0 self-start"
                loading={savingPurpose === item.purpose}
                aria-label={`${status.kind === "ACTIVE" ? "Thu hồi" : "Đồng ý"}: ${item.label}`}
                onClick={() => (status.kind === "ACTIVE" ? onWithdraw(item) : onGrant(item))}
              >
                {status.kind === "ACTIVE" ? "Thu hồi…" : "Đồng ý"}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
