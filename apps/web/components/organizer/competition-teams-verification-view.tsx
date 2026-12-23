"use client";
// Màn hình Ban Tổ Chức xác minh sinh viên dùng email cá nhân trong phạm vi cuộc thi (B12, SC-25).
import Link from "next/link";
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import type { StudentVerificationDecision } from "@ud-nexus/core";

import { PaginationControls } from "@/components/portal/pagination-controls";
import {
  Button,
  Card,
  DataTable,
  Dialog,
  EmptyState,
  ErrorAlert,
  LoadingSkeleton,
  StatusBadge,
  TextField,
  type DataTableColumn,
} from "@/components/ui";
import { requestPortalJson, type ApiProblem } from "@/lib/portal/api-client";
import { pageParam, parsePageParam, replaceUrlParams } from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import {
  STUDENT_VERIFICATION_REASON_MAX_LENGTH,
  canVerifyInCompetition,
  formatDeclaredUniversity,
  formatTeamMemberRole,
  getFallbackValidPage,
  isAllStudentsVerified,
  validateStudentVerificationDecision,
  type StudentVerificationResult,
  type UnverifiedCompetitionStudent,
  type UnverifiedStudentsPageData,
} from "./student-verification-model";

export interface CompetitionTeamsVerificationViewProps {
  readonly competitionId: string;
  readonly competitionTitle: string;
  readonly competitionStatus: string;
  readonly organizerUnitName: string;
  /** Dữ liệu khởi tạo tùy chọn (hữu ích cho SSR hoặc kiểm thử). */
  readonly initialData?: UnverifiedStudentsPageData;
  /** Lỗi khởi tạo tùy chọn (hữu ích cho kiểm thử). */
  readonly initialError?: ApiProblem | null;
}

interface DecisionDialogState {
  readonly student: UnverifiedCompetitionStudent;
  readonly decision: StudentVerificationDecision;
}

const DEFAULT_PAGE_SIZE = 20;

export function CompetitionTeamsVerificationView({
  competitionId,
  competitionTitle,
  competitionStatus,
  organizerUnitName,
  initialData,
  initialError = null,
}: CompetitionTeamsVerificationViewProps) {
  const param = useUrlParams();
  const [pageData, setPageData] = useState<UnverifiedStudentsPageData | null>(initialData ?? null);
  const [currentPage, setCurrentPage] = useState<number>(
    initialData?.meta.page ?? parsePageParam(param("page")),
  );
  const [initialPage] = useState(currentPage);
  useEffect(() => replaceUrlParams({ page: pageParam(currentPage) }), [currentPage]);
  const [loading, setLoading] = useState<boolean>(
    initialData === undefined && initialError === null,
  );
  const [loadError, setLoadError] = useState<ApiProblem | null>(initialError);

  const [dialogState, setDialogState] = useState<DecisionDialogState | null>(null);
  const [reasonInput, setReasonInput] = useState<string>("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<ApiProblem | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [recheckingStatus, setRecheckingStatus] = useState<boolean>(false);

  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const reasonFieldId = useId();
  const tabId = useId();
  const panelId = useId();

  const canVerify = canVerifyInCompetition(competitionStatus);

  const fetchUnverifiedStudents = useCallback(
    async (page: number, allowFallback = true) => {
      setLoading(true);
      setLoadError(null);
      try {
        const url = `/api/v1/organizer/competitions/${encodeURIComponent(competitionId)}/unverified-students?page=${page}&size=${DEFAULT_PAGE_SIZE}`;
        const result = await requestPortalJson<UnverifiedStudentsPageData>(url, { method: "GET" });
        if (!result.ok) {
          setLoadError(result.problem);
          return;
        }
        const fallbackPage = allowFallback
          ? getFallbackValidPage(page, result.data.data.length, result.data.meta)
          : null;
        if (fallbackPage !== null) {
          await fetchUnverifiedStudents(fallbackPage, false);
          return;
        }
        setPageData(result.data);
        setCurrentPage(result.data.meta.page);
      } finally {
        setLoading(false);
      }
    },
    [competitionId],
  );

  useEffect(() => {
    if (initialData !== undefined || initialError !== null) {
      return;
    }
    let active = true;
    const url = `/api/v1/organizer/competitions/${encodeURIComponent(competitionId)}/unverified-students?page=${initialPage}&size=${DEFAULT_PAGE_SIZE}`;
    void requestPortalJson<UnverifiedStudentsPageData>(url, { method: "GET" }).then((result) => {
      if (!active) return;
      if (result.ok) {
        setPageData(result.data);
        setCurrentPage(result.data.meta.page);
        setLoadError(null);
      } else {
        setLoadError(result.problem);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [competitionId, initialData, initialError, initialPage]);

  function openDecisionDialog(
    student: UnverifiedCompetitionStudent,
    decision: StudentVerificationDecision,
  ) {
    setDialogState({ student, decision });
    setReasonInput("");
    setReasonError(null);
    setSubmitError(null);
  }

  function closeDecisionDialog() {
    if (submitting) return;
    setDialogState(null);
    setReasonInput("");
    setReasonError(null);
    setSubmitError(null);
  }

  async function handleSubmitDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dialogState === null || submitting) return;

    const validation = validateStudentVerificationDecision(dialogState.decision, reasonInput);
    if (!validation.ok) {
      setReasonError(validation.error);
      document.getElementById(reasonFieldId)?.focus();
      return;
    }

    setReasonError(null);
    setSubmitError(null);
    setSubmitting(true);

    let result;
    try {
      const url = `/api/v1/organizer/competitions/${encodeURIComponent(competitionId)}/students/${encodeURIComponent(dialogState.student.userId)}/verification`;
      result = await requestPortalJson<StudentVerificationResult>(url, {
        method: "PATCH",
        body: validation.payload,
      });
    } finally {
      setSubmitting(false);
    }

    if (!result.ok) {
      setSubmitError(result.problem);
      if (result.status === 0) {
        setRecheckingStatus(true);
        try {
          await fetchUnverifiedStudents(currentPage);
        } finally {
          setRecheckingStatus(false);
        }
      }
      return;
    }

    const targetName = dialogState.student.fullName;
    const actionDecision = dialogState.decision;
    setDialogState(null);
    setReasonInput("");
    setReasonError(null);
    setSubmitError(null);

    if (actionDecision === "VERIFY") {
      setStatusNotice(`Đã xác nhận định danh sinh viên ${targetName} (xác minh thủ công).`);
      await fetchUnverifiedStudents(currentPage);
    } else {
      setStatusNotice(
        `Đã từ chối xác minh sinh viên ${targetName} và ghi nhận lý do đối chiếu vào nhật ký.`,
      );
    }
  }

  const rows = pageData?.data ?? [];
  const meta = pageData?.meta;

  const columns: readonly DataTableColumn<UnverifiedCompetitionStudent>[] = [
    {
      key: "fullName",
      header: "Họ và tên",
      cell: (row) => <span className="font-medium text-text">{row.fullName}</span>,
    },
    {
      key: "email",
      header: "Email cá nhân",
      cell: (row) => <span className="break-all text-sm text-text">{row.email}</span>,
    },
    {
      key: "university",
      header: "Trường đã khai báo",
      cell: (row) => (
        <span className="text-sm text-text">{formatDeclaredUniversity(row.university)}</span>
      ),
    },
    {
      key: "studentCode",
      header: "MSSV",
      cell: (row) => (
        <span className="font-mono text-sm text-text">
          {row.studentCode !== null && row.studentCode.trim() !== ""
            ? row.studentCode
            : "Chưa khai báo"}
        </span>
      ),
    },
    {
      key: "team",
      header: "Đội thi & vai trò",
      cell: (row) => (
        <div className="flex flex-col gap-1">
          <span className="font-medium text-text">{row.team.name}</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm text-muted">{formatTeamMemberRole(row.team.memberRole)}</span>
            <StatusBadge status={row.team.status} />
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: () => <StatusBadge status="UNVERIFIED" label="Chưa xác minh" />,
    },
    {
      key: "actions",
      header: "Thao tác",
      cell: (row) => (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabledReason={!canVerify ? "Cuộc thi chưa mở xác minh" : undefined}
            aria-label={`Xác nhận sinh viên ${row.fullName}`}
            onClick={() => openDecisionDialog(row, "VERIFY")}
          >
            Xác nhận
          </Button>
          <Button
            type="button"
            variant="danger-outline"
            size="sm"
            disabledReason={!canVerify ? "Cuộc thi chưa mở xác minh" : undefined}
            aria-label={`Từ chối xác minh sinh viên ${row.fullName}`}
            onClick={() => openDecisionDialog(row, "REJECT")}
          >
            Từ chối
          </Button>
        </div>
      ),
    },
  ];

  const isRejectDialog = dialogState?.decision === "REJECT";

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/organizer"
          className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          <span aria-hidden="true">←</span>
          Quay lại không gian Ban tổ chức
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold text-text">
              Xác minh sinh viên — {competitionTitle}
            </h1>
            <p className="text-sm text-muted">Đơn vị tổ chức: {organizerUnitName}</p>
          </div>
          <StatusBadge status={competitionStatus} />
        </div>
      </div>

      {!canVerify && (
        <ErrorAlert
          blocking={false}
          title="Cuộc thi chưa ở trạng thái cho phép xác minh"
          message="Ban tổ chức chỉ có thể xác nhận hoặc từ chối sinh viên khi cuộc thi đang công bố, đang chấm hoặc đã công bố kết quả."
          hint="Hãy công bố cuộc thi trước khi thực hiện đối chiếu định danh sinh viên."
        />
      )}

      {statusNotice !== null && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-success bg-success-subtle px-4 py-3 text-sm font-medium text-success"
        >
          <span>{statusNotice}</span>
          <Button
            type="button"
            variant="text"
            size="sm"
            onClick={() => setStatusNotice(null)}
            aria-label="Đóng thông báo kết quả"
          >
            Đóng
          </Button>
        </div>
      )}

      <div role="tablist" aria-label="Phân mục xác minh đội thi" className="border-b border-border">
        <button
          id={tabId}
          type="button"
          role="tab"
          aria-selected="true"
          aria-controls={panelId}
          className="inline-flex min-h-touch items-center gap-2 border-b-2 border-primary px-4 py-2.5 text-sm font-semibold text-primary"
        >
          <span>Chưa xác minh</span>
          {meta !== undefined && (
            <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-xs font-medium text-text tabular-nums">
              {meta.total}
            </span>
          )}
        </button>
      </div>

      <div id={panelId} role="tabpanel" aria-labelledby={tabId} className="flex flex-col gap-4">
        <Card headingLevel={2} title="Danh sách sinh viên dùng email cá nhân chờ đối chiếu">
          <p className="mb-4 text-sm text-muted">
            Đối chiếu thông tin trường và MSSV sinh viên đã khai báo trước khi xác nhận hoặc từ chối
            kèm lý do.
          </p>
          {loading ? (
            <LoadingSkeleton
              variant="table"
              count={4}
              label="Đang tải danh sách sinh viên chưa xác minh"
            />
          ) : loadError !== null ? (
            <ErrorAlert
              title="Không thể tải danh sách sinh viên chưa xác minh"
              message={loadError.message}
              hint={loadError.hint}
              correlationId={loadError.correlationId}
              onRetry={() => void fetchUnverifiedStudents(currentPage)}
            />
          ) : isAllStudentsVerified(rows.length, meta) ? (
            <EmptyState
              headingLevel={2}
              icon="check"
              title="Không có sinh viên chưa xác minh"
              description="Tất cả sinh viên dùng email cá nhân trong các đội đang hoạt động của cuộc thi này đã được đối chiếu."
            />
          ) : rows.length === 0 && meta !== undefined && meta.total > 0 ? (
            <div className="flex flex-col items-start gap-3 rounded-md border border-border bg-surface-sunken p-4">
              <p className="text-sm text-text">
                Trang hiện tại không còn bản ghi, nhưng vẫn còn{" "}
                <span className="font-semibold tabular-nums">{meta.total}</span> sinh viên chưa xác
                minh.
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void fetchUnverifiedStudents(Math.max(1, meta.totalPages))}
              >
                Quay về trang {Math.max(1, meta.totalPages)}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <DataTable
                caption="Danh sách sinh viên chưa xác minh thuộc các đội hoạt động của cuộc thi"
                hideCaption
                columns={columns}
                rows={rows}
                rowKey={(row) => `${row.team.id}:${row.userId}`}
              />

              {meta !== undefined && (
                <PaginationControls
                  meta={meta}
                  ariaLabel="Phân trang danh sách sinh viên chưa xác minh"
                  itemLabel="sinh viên"
                  loading={loading}
                  onPageChange={(nextPage) => void fetchUnverifiedStudents(nextPage)}
                />
              )}
            </div>
          )}
        </Card>
      </div>

      <Dialog
        open={dialogState !== null}
        onClose={closeDecisionDialog}
        closeDisabled={submitting}
        title={
          isRejectDialog
            ? `Từ chối xác minh: ${dialogState?.student.fullName ?? ""}`
            : `Xác nhận sinh viên: ${dialogState?.student.fullName ?? ""}`
        }
        description={
          isRejectDialog
            ? "Sinh viên vẫn giữ trạng thái chưa xác minh. Lý do từ chối bắt buộc được lưu vào nhật ký đối chiếu."
            : "Tài khoản sinh viên sẽ được cấp trạng thái xác minh thủ công để tham gia đầy đủ cuộc thi."
        }
      >
        {dialogState !== null && (
          <form
            onSubmit={(event) => void handleSubmitDecision(event)}
            noValidate
            className="flex flex-col gap-4"
          >
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-md border border-border bg-surface-sunken p-3 text-sm">
              <dt className="text-muted">Email:</dt>
              <dd className="break-all text-text">{dialogState.student.email}</dd>
              <dt className="text-muted">Trường:</dt>
              <dd className="text-text">
                {formatDeclaredUniversity(dialogState.student.university)}
              </dd>
              <dt className="text-muted">MSSV:</dt>
              <dd className="font-mono text-text">
                {dialogState.student.studentCode ?? "Chưa khai báo"}
              </dd>
              <dt className="text-muted">Đội thi:</dt>
              <dd className="text-text">
                {dialogState.student.team.name} (
                {formatTeamMemberRole(dialogState.student.team.memberRole)})
              </dd>
            </dl>

            {submitError !== null && (
              <ErrorAlert
                title="Không thể lưu quyết định xác minh"
                message={submitError.message}
                hint={submitError.hint}
                correlationId={submitError.correlationId}
              />
            )}

            <div className="flex flex-col gap-1">
              <TextField
                id={reasonFieldId}
                label={isRejectDialog ? "Lý do từ chối" : "Ghi chú đối chiếu (tùy chọn)"}
                required={isRejectDialog}
                maxLength={STUDENT_VERIFICATION_REASON_MAX_LENGTH}
                value={reasonInput}
                onChange={(event) => {
                  setReasonInput(event.target.value);
                  if (reasonError !== null) {
                    setReasonError(null);
                  }
                }}
                placeholder={
                  isRejectDialog
                    ? "Ví dụ: MSSV không khớp danh sách sinh viên của trường đã khai báo"
                    : "Ví dụ: Đã đối chiếu thẻ sinh viên hợp lệ"
                }
                hint={
                  isRejectDialog
                    ? `Bắt buộc nhập lý do rõ ràng (tối đa ${STUDENT_VERIFICATION_REASON_MAX_LENGTH} ký tự).`
                    : `Có thể bỏ trống hoặc nhập ghi chú ngắn (tối đa ${STUDENT_VERIFICATION_REASON_MAX_LENGTH} ký tự).`
                }
                error={reasonError}
                disabled={submitting}
              />
            </div>

            <div className="flex flex-wrap justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="secondary"
                disabledReason={submitting ? "Đang gửi quyết định" : undefined}
                onClick={closeDecisionDialog}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                variant={isRejectDialog ? "danger" : "primary"}
                loading={submitting || recheckingStatus}
                disabledReason={recheckingStatus ? "Đang tải lại trạng thái mới nhất" : undefined}
              >
                {submitting
                  ? "Đang xử lý…"
                  : recheckingStatus
                    ? "Đang tải lại trạng thái…"
                    : isRejectDialog
                      ? "Từ chối xác minh"
                      : "Xác nhận sinh viên"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </section>
  );
}
