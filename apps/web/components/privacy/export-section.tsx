"use client";
// Yêu cầu và tải bản sao dữ liệu cá nhân (SC-07, API-13, API-14).
import { DATA_EXPORT_RETENTION_DAYS } from "@ud-nexus/core/data-requests";
import { useState } from "react";

import { Button, ErrorAlert, LoadingSkeleton, StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import type { ApiProblem } from "@/lib/portal/api-client";
import { formatVietnamDateTime } from "@/lib/teams/view-models";

import type { DataRequest } from "./privacy-model";
import { useDataRequest } from "./use-data-request";

export function ExportSection() {
  const { request, isOpen, isLoaded, loadProblem, submit, retry } = useDataRequest("EXPORT");
  const [isSending, setIsSending] = useState(false);
  const [problem, setProblem] = useState<ApiProblem | null>(null);

  async function handleRequest() {
    if (isSending) return;
    setIsSending(true);
    setProblem(await submit());
    setIsSending(false);
  }

  return (
    <section aria-labelledby="export-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="export-heading" className="text-xl">
          Bản sao dữ liệu
        </h2>
        <p className="text-muted">
          Tệp JSON gồm hồ sơ, chấp thuận, đội, bài nộp, bài đăng và tin nhắn của bạn. Không có danh
          tính hay tin nhắn của người khác. Tệp được giữ {DATA_EXPORT_RETENTION_DAYS} ngày.
        </p>
      </div>
      {loadProblem !== null && (
        <ErrorAlert
          title="Không tải được trạng thái bản sao"
          message={loadProblem.message}
          hint={loadProblem.hint}
          onRetry={retry}
        />
      )}
      {!isLoaded && loadProblem === null && (
        <LoadingSkeleton variant="lines" count={1} label="Đang tải trạng thái bản sao" />
      )}
      {isLoaded && (
        <>
          {request !== null && <ExportStatus request={request} isOpen={isOpen} />}
          {problem !== null && <ErrorAlert message={problem.message} hint={problem.hint} />}
          {!isOpen && (
            <Button
              variant="secondary"
              className="self-start max-sm:w-full"
              loading={isSending}
              onClick={() => void handleRequest()}
            >
              {request?.downloadUrl ? "Yêu cầu bản sao mới" : "Yêu cầu bản sao"}
            </Button>
          )}
        </>
      )}
    </section>
  );
}

function ExportStatus({
  request,
  isOpen,
}: {
  readonly request: DataRequest;
  readonly isOpen: boolean;
}) {
  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">
          Yêu cầu lúc {formatVietnamDateTime(request.createdAt)}
        </span>
        {isOpen && <StatusBadge status="PENDING" label="Đang xử lý" />}
        {request.status === "DONE" &&
          (request.downloadUrl === null ? (
            <StatusBadge status="EXPIRED" label="Tệp đã hết hạn" />
          ) : (
            <StatusBadge status="DONE" label="Đã sẵn sàng" />
          ))}
        {request.status === "REJECTED" && <StatusBadge status="REJECTED" label="Chưa tạo được" />}
      </div>
      {isOpen && (
        <p className="text-sm text-muted">Bạn có thể rời trang này rồi quay lại tải sau.</p>
      )}
      {request.status === "REJECTED" && request.rejectReason !== null && (
        <p className="text-sm">{request.rejectReason}</p>
      )}
      {request.downloadUrl !== null && (
        <>
          <a
            href={request.downloadUrl}
            download
            className={`${actionStyles("primary")} self-start max-sm:w-full`}
          >
            Tải bản sao
          </a>
          {request.exportExpiresAt !== null && (
            <p className="text-sm text-muted">
              Tải được tới {formatVietnamDateTime(request.exportExpiresAt)}. Tệp chứa dữ liệu cá
              nhân, đừng tải trên máy dùng chung.
            </p>
          )}
        </>
      )}
    </div>
  );
}
