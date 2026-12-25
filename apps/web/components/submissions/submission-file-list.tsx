"use client";

import { useState } from "react";

import { Button } from "@/components/ui";
import { downloadSubmissionFile, isSubmissionApiClientError } from "@/lib/submissions/api-client";
import { formatFileSize } from "@/lib/submissions/workspace-model";

interface ReviewFile {
  readonly fileId: string;
  readonly originalName: string;
  readonly sizeBytes: number;
}

/** Tệp của bài đã nộp cho Giám khảo và Ban tổ chức: chỉ đọc, tải qua API-38 có kiểm quyền. */
export function SubmissionFileList({
  submissionId,
  files,
}: {
  readonly submissionId: string;
  readonly files: readonly ReviewFile[];
}) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ fileId: string; message: string } | null>(null);

  async function download(file: ReviewFile) {
    setDownloadingId(file.fileId);
    setFailure(null);
    try {
      await downloadSubmissionFile(submissionId, file.fileId, file.originalName);
    } catch (error) {
      setFailure({
        fileId: file.fileId,
        message: isSubmissionApiClientError(error)
          ? [error.message, error.hint].filter(Boolean).join(" ")
          : "Không tải được tệp lúc này. Thử lại sau ít giây.",
      });
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <ul className="mt-2 divide-y divide-border">
      {files.map((file) => (
        <li key={file.fileId} className="py-3 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 text-sm">
              <p className="break-all">{file.originalName}</p>
              <p className="text-muted">{formatFileSize(file.sizeBytes)}</p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              loading={downloadingId === file.fileId}
              aria-label={`Tải xuống ${file.originalName}`}
              onClick={() => void download(file)}
            >
              Tải xuống
            </Button>
          </div>
          {failure?.fileId === file.fileId && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {failure.message}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
