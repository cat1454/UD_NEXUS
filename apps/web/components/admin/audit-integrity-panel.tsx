"use client";

import { useEffect, useRef, useState } from "react";

import { Button, ErrorAlert } from "@/components/ui";
import { requestPortalJson, type ApiProblem } from "@/lib/portal/api-client";

import { describeAuditRange, vnDateTimeToIso } from "./audit-actions";

interface IntegrityResult {
  readonly valid: boolean;
  readonly checkedCount: number;
  readonly firstBrokenId: string | null;
}

export function AuditIntegrityPanel({ from, to }: { readonly from: string; readonly to: string }) {
  const [integrity, setIntegrity] = useState<IntegrityResult | null>(null);
  const [integrityError, setIntegrityError] = useState<ApiProblem | null>(null);
  const [checkingIntegrity, setCheckingIntegrity] = useState(false);
  const integrityRequestSeq = useRef(0);

  useEffect(
    () => () => {
      integrityRequestSeq.current += 1;
    },
    [],
  );

  async function checkIntegrity() {
    const requestSeq = ++integrityRequestSeq.current;
    setCheckingIntegrity(true);
    setIntegrity(null);
    setIntegrityError(null);
    const params = new URLSearchParams();
    const fromIso = vnDateTimeToIso(from);
    const toIsoValue = vnDateTimeToIso(to);
    if (fromIso) params.set("from", fromIso);
    if (toIsoValue) params.set("to", toIsoValue);
    const query = params.size > 0 ? `?${params.toString()}` : "";
    try {
      const result = await requestPortalJson<IntegrityResult>(
        `/api/v1/admin/audit-logs/integrity${query}`,
      );
      if (requestSeq !== integrityRequestSeq.current) return;
      if (result.ok) setIntegrity(result.data);
      else setIntegrityError(result.problem);
    } finally {
      if (requestSeq === integrityRequestSeq.current) setCheckingIntegrity(false);
    }
  }

  return (
    <>
      <section
        aria-label="Kiểm tra nhật ký"
        className="flex flex-col items-start gap-3 rounded-md border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <p className="text-sm text-muted">
          Phạm vi kiểm tra: <span className="text-text">{describeAuditRange({ from, to })}</span>.
          Người thực hiện và mã hành động không ảnh hưởng tới phạm vi này.
        </p>
        <Button
          type="button"
          variant="secondary"
          className="shrink-0"
          loading={checkingIntegrity}
          onClick={() => void checkIntegrity()}
        >
          Kiểm tra nhật ký có bị sửa
        </Button>
      </section>

      {integrityError && (
        <ErrorAlert
          title="Không kiểm tra được nhật ký"
          message={integrityError.message}
          hint={integrityError.hint}
          correlationId={integrityError.correlationId}
        />
      )}
      {integrity && (
        <div
          role={integrity.valid ? "status" : "alert"}
          className={
            integrity.valid
              ? "rounded-md border border-success/40 bg-success-subtle px-4 py-3 text-text"
              : "rounded-md border border-danger/50 bg-danger-subtle px-4 py-3 text-text"
          }
        >
          {integrity.valid
            ? `Nhật ký không bị sửa: đã kiểm tra ${integrity.checkedCount} bản ghi.`
            : `Phát hiện bản ghi bị sửa, bắt đầu từ #${integrity.firstBrokenId ?? "không xác định"}; đã kiểm tra ${integrity.checkedCount} bản ghi.`}
        </div>
      )}
    </>
  );
}
