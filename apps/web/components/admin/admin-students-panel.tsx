"use client";
// Tab Xác minh sinh viên của trang Thẩm định (API-120): lọc theo trạng thái, trường và từ khóa. Dòng vừa
// xử lý ở nguyên chỗ với trạng thái mới, huy hiệu nảy nhẹ và thông báo kết quả nằm ngay trên bảng.
import { STUDENT_VERIFICATION_REASON_MAX_LENGTH } from "@ud-nexus/core";
import { useEffect, useId, useState } from "react";

import { formatUniversityOption, formatVnDateTime } from "@/components/organizer/unit-labels";
import { PaginationControls } from "@/components/portal/pagination-controls";
import {
  Button,
  DataTable,
  Dialog,
  EmptyState,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  StatusBadge,
  TextField,
  type DataTableColumn,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { adminUserVerificationFormSchema, type AdminUserDecision } from "@/lib/admin/schemas";
import { requestPortalJson, type ApiProblem, type PaginationMeta } from "@/lib/portal/api-client";
import {
  choiceParam,
  pageParam,
  parseChoiceParam,
  parseIdParam,
  parsePageParam,
  replaceUrlParams,
} from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import {
  REASON_REQUIRED_HINT,
  STUDENT_STATUS_FILTERS,
  buildStudentsUrl,
  studentVerificationBadge,
  studentsEmptyCopy,
  type StudentStatusFilter,
} from "./admin-units-model";
import { FeedbackNote } from "./feedback-note";
import { FilterChips } from "./filter-chips";
import { ReasonField } from "./reason-field";
import { RefreshingRegion } from "./refreshing-region";
import { UniversityFilter, type UniversitySummary } from "./university-filter";
import { useDebouncedValue } from "./use-debounced-value";
import type { PagedResponse } from "./use-paged-list";

interface AdminUserVerificationItem {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly studentCode: string | null;
  readonly verificationStatus: "UNVERIFIED" | "DOMAIN_VERIFIED" | "MANUALLY_VERIFIED";
  readonly universityId: string | null;
  readonly university: UniversitySummary | null;
  readonly awaitingIdentityUpdate: boolean;
  readonly accountStatus: string;
  readonly verifiedById: string | null;
  readonly verifiedAt: string | null;
  readonly createdAt: string;
}

/** Kết quả tải gắn với khóa truy vấn: khóa hiện tại khác khóa đã tải nghĩa là đang tải lại. */
interface ListState<T> {
  readonly key: string;
  readonly items: readonly T[];
  readonly meta: PaginationMeta | null;
  readonly error: ApiProblem | null;
  /** Đã từng tải thành công: chưa thì hiện khung xương thay vì câu trống khi đang thử lại. */
  readonly loaded: boolean;
}

interface UserVerificationModalState {
  readonly user: AdminUserVerificationItem;
  readonly decision: AdminUserDecision;
}

const USER_DECISION_META: Readonly<
  Record<
    AdminUserDecision,
    {
      title: string;
      consequence: string;
      confirmLabel: string;
      pendingLabel: string;
      variant: "primary" | "danger";
    }
  >
> = {
  VERIFY: {
    title: "Xác nhận sinh viên này?",
    consequence:
      "Tài khoản được đánh dấu đã xác minh và tham gia được các cuộc thi yêu cầu xác minh.",
    confirmLabel: "Xác nhận sinh viên",
    pendingLabel: "Đang xác nhận…",
    variant: "primary",
  },
  REJECT: {
    title: "Từ chối xác minh sinh viên này?",
    consequence:
      "Tài khoản giữ trạng thái chưa xác minh và chỉ được xét lại khi sinh viên đổi trường hoặc MSSV. Sinh viên nhận thông báo kèm lý do bạn ghi.",
    confirmLabel: "Từ chối sinh viên",
    pendingLabel: "Đang từ chối…",
    variant: "danger",
  },
};

/** Huy hiệu biểu tượng ở đầu hộp thoại từ chối, cùng kiểu ConfirmDialog của thao tác không hoàn tác. */
const DANGER_HEADER_ICON = (
  <span
    aria-hidden="true"
    className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-danger-subtle text-danger"
  >
    <Icon name="alert" className="size-6" />
  </span>
);

const STUDENT_STATUSES = STUDENT_STATUS_FILTERS.map((option) => option.value);
const DEFAULT_STUDENT_STATUS: StudentStatusFilter = "UNVERIFIED";

export function AdminStudentsPanel({
  universities,
  unverifiedCount,
  onChanged,
}: {
  readonly universities: readonly UniversitySummary[];
  /** `null`: chưa biết số tài khoản đang chờ. */
  readonly unverifiedCount: number | null;
  /** Vừa ghi một quyết định; khung trang tải lại số đếm. */
  readonly onChanged: () => void;
}) {
  const param = useUrlParams();
  const studentStatusFilter = parseChoiceParam(
    param("studentStatus"),
    STUDENT_STATUSES,
    DEFAULT_STUDENT_STATUS,
  );
  const studentUniversityFilter = parseIdParam(param("studentUniversity"));
  const [studentKeywordInput, setStudentKeywordInput] = useState("");
  const studentKeyword = useDebouncedValue(studentKeywordInput.trim(), 300);
  // Từ khóa có thể là tên hoặc email sinh viên nên không ghi lên đường dẫn.
  const studentPage = parsePageParam(param("studentPage"));
  const [studentsReload, setStudentsReload] = useState(0);
  const [studentsState, setStudentsState] = useState<ListState<AdminUserVerificationItem> | null>(
    null,
  );
  const [userModal, setUserModal] = useState<UserVerificationModalState | null>(null);
  const [userReason, setUserReason] = useState("");
  const [userReasonError, setUserReasonError] = useState<string | null>(null);
  const [userSubmitting, setUserSubmitting] = useState(false);
  const [userActionError, setUserActionError] = useState<ApiProblem | null>(null);
  const [studentFeedback, setStudentFeedback] = useState<string | null>(null);
  const [poppedUserId, setPoppedUserId] = useState<string | null>(null);

  const userReasonInputId = useId();

  const studentsUrl = buildStudentsUrl({
    page: studentPage,
    status: studentStatusFilter,
    universityId: studentUniversityFilter,
    keyword: studentKeyword,
  });
  const studentsKey = `${studentsUrl}#${studentsReload}`;
  const studentsLoading = studentsState?.key !== studentsKey;

  useEffect(() => {
    let active = true;
    void requestPortalJson<PagedResponse<AdminUserVerificationItem>>(studentsUrl).then((res) => {
      if (!active) return;
      if (!res.ok) {
        setStudentsState((prev) => ({
          key: studentsKey,
          items: prev?.items ?? [],
          meta: prev?.meta ?? null,
          error: res.problem,
          loaded: prev?.loaded ?? false,
        }));
        return;
      }
      const items = res.data.data ?? [];
      const meta = res.data.meta;
      if (items.length === 0 && meta.total > 0 && meta.page > meta.totalPages) {
        replaceUrlParams({ studentPage: pageParam(meta.totalPages) });
        return;
      }
      setStudentsState({ key: studentsKey, items, meta, error: null, loaded: true });
    });
    return () => {
      active = false;
    };
  }, [studentsKey, studentsUrl]);

  function openUserVerificationModal(user: AdminUserVerificationItem, decision: AdminUserDecision) {
    setUserModal({ user, decision });
    setUserReason("");
    setUserReasonError(null);
    setUserActionError(null);
    setStudentFeedback(null);
  }

  async function handleSubmitUserVerification() {
    if (userModal === null) return;
    const parsed = adminUserVerificationFormSchema.safeParse({
      decision: userModal.decision,
      reason: userReason,
    });
    if (!parsed.success) {
      setUserReasonError(
        parsed.error.issues[0]?.message ?? "Vui lòng nhập lý do đối chiếu hợp lệ.",
      );
      return;
    }

    setUserSubmitting(true);
    setUserReasonError(null);
    setUserActionError(null);
    let res;
    try {
      res = await requestPortalJson<{
        userId: string;
        decision: AdminUserDecision;
        verificationStatus: string;
      }>(`/api/v1/admin/users/${userModal.user.id}/verification`, {
        method: "PATCH",
        body: parsed.data,
      });
    } finally {
      setUserSubmitting(false);
    }

    if (!res.ok) {
      setUserActionError(res.problem);
      if (res.status === 0 || res.status === 409) setStudentsReload((n) => n + 1);
      return;
    }

    const target = userModal.user;
    const verified = parsed.data.decision === "VERIFY";
    setStudentsState((prev) =>
      prev === null
        ? prev
        : {
            ...prev,
            items: prev.items.map((row) =>
              row.id === target.id
                ? verified
                  ? {
                      ...row,
                      verificationStatus: "MANUALLY_VERIFIED" as const,
                      verifiedAt: new Date().toISOString(),
                    }
                  : { ...row, awaitingIdentityUpdate: true }
                : row,
            ),
          },
    );
    setPoppedUserId(target.id);
    setStudentFeedback(
      verified
        ? `Đã xác minh sinh viên ${target.fullName}.`
        : `Đã từ chối xác minh ${target.fullName}. Sinh viên cần đổi trường hoặc MSSV để được xét lại.`,
    );
    setUserModal(null);
    onChanged();
  }

  const studentColumns: readonly DataTableColumn<AdminUserVerificationItem>[] = [
    {
      key: "student",
      header: "Sinh viên",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-medium break-words text-text">{row.fullName}</span>
          <span className="text-sm text-muted [overflow-wrap:anywhere]">{row.email}</span>
        </div>
      ),
    },
    {
      key: "identity",
      header: "Trường và MSSV",
      cell: (row) => (
        <div className="flex flex-col gap-1 text-sm">
          <span>
            {row.university ? formatUniversityOption(row.university) : "Chưa khai báo trường"}
          </span>
          <span className="text-muted">
            MSSV: <span className="font-mono">{row.studentCode ?? "—"}</span>
          </span>
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (row) => {
        const popped = row.id === poppedUserId;
        const badge = studentVerificationBadge(row);
        return (
          <span
            key={popped ? `${row.verificationStatus}-${row.awaitingIdentityUpdate}-pop` : "badge"}
            className={cx("inline-flex w-fit", popped && "ui-pop")}
          >
            <StatusBadge status={badge.status} label={badge.label} />
          </span>
        );
      },
    },
    {
      key: "actions",
      header: "Thao tác",
      cell: (row) =>
        row.awaitingIdentityUpdate ? (
          <span className="flex items-start gap-1 text-sm text-muted">
            <Icon name="clock" className="mt-1 shrink-0" />
            Chờ sinh viên đổi trường hoặc MSSV
          </span>
        ) : row.verificationStatus === "UNVERIFIED" ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="danger-outline"
              onClick={() => openUserVerificationModal(row, "REJECT")}
            >
              Từ chối
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => openUserVerificationModal(row, "VERIFY")}
            >
              Xác nhận
            </Button>
          </div>
        ) : (
          <span className="text-sm text-muted">
            {row.verifiedAt ? `Xác minh lúc ${formatVnDateTime(row.verifiedAt)}` : "Đã xác minh"}
          </span>
        ),
    },
  ];

  const studentsEmpty = studentsEmptyCopy(studentStatusFilter, {
    keyword: studentKeyword,
    filteredBySchool: studentUniversityFilter !== "",
  });

  const userDecision = userModal ? USER_DECISION_META[userModal.decision] : null;
  const studentChipOptions = STUDENT_STATUS_FILTERS.map((option) =>
    option.value === "UNVERIFIED" && unverifiedCount !== null
      ? { ...option, count: unverifiedCount }
      : option,
  );
  const userReasonMissing = userReason.trim() === "";

  return (
    <>
      <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 shadow-sm">
        <FilterChips
          legend="Trạng thái xác minh"
          options={studentChipOptions}
          value={studentStatusFilter}
          onChange={(value) => {
            replaceUrlParams({
              studentStatus: choiceParam(value, DEFAULT_STUDENT_STATUS),
              studentPage: "",
            });
            setStudentFeedback(null);
            setPoppedUserId(null);
          }}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            label="Tìm theo tên, email hoặc MSSV"
            type="search"
            value={studentKeywordInput}
            onChange={(event) => {
              setStudentKeywordInput(event.target.value);
              replaceUrlParams({ studentPage: "" });
            }}
            placeholder="Ví dụ: Nguyễn Văn An"
          />
          <UniversityFilter
            universities={universities}
            value={studentUniversityFilter}
            onChange={(universityId) => {
              replaceUrlParams({ studentUniversity: universityId, studentPage: "" });
              setStudentFeedback(null);
              setPoppedUserId(null);
            }}
          />
        </div>
      </div>

      {studentFeedback && (
        <FeedbackNote onDismiss={() => setStudentFeedback(null)}>{studentFeedback}</FeedbackNote>
      )}

      {studentsState?.error && !studentsLoading ? (
        <ErrorAlert
          title="Không tải được danh sách sinh viên"
          message={studentsState.error.message}
          hint={studentsState.error.hint}
          correlationId={studentsState.error.correlationId}
          onRetry={() => setStudentsReload((n) => n + 1)}
        />
      ) : studentsState === null || !studentsState.loaded ? (
        <LoadingSkeleton variant="table" count={4} label="Đang tải tài khoản sinh viên" />
      ) : (
        <RefreshingRegion refreshing={studentsLoading} label="Đang cập nhật danh sách…">
          {studentsState.items.length === 0 ? (
            <EmptyState
              headingLevel={2}
              className="ui-enter"
              icon={
                studentStatusFilter === "UNVERIFIED" && studentKeyword === "" ? "check" : "inbox"
              }
              title={studentsEmpty.title}
              description={studentsEmpty.description}
              action={
                studentKeywordInput !== "" ||
                studentStatusFilter !== "" ||
                studentUniversityFilter !== "" ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setStudentKeywordInput("");
                      replaceUrlParams({
                        studentStatus: choiceParam("", DEFAULT_STUDENT_STATUS),
                        studentUniversity: "",
                        studentPage: "",
                      });
                    }}
                  >
                    Bỏ bộ lọc
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="ui-enter">
              <DataTable
                caption="Tài khoản sinh viên cần đối chiếu"
                hideCaption
                columns={studentColumns}
                rows={studentsState.items}
                rowKey={(row) => row.id}
              />
            </div>
          )}
        </RefreshingRegion>
      )}
      {!studentsState?.error && studentsState?.meta && (
        <PaginationControls
          meta={studentsState.meta}
          ariaLabel="Phân trang tài khoản sinh viên"
          itemLabel="tài khoản"
          loading={studentsLoading}
          onPageChange={(nextPage) => replaceUrlParams({ studentPage: pageParam(nextPage) })}
        />
      )}

      <Dialog
        open={userModal !== null}
        onClose={() => {
          if (!userSubmitting) setUserModal(null);
        }}
        closeDisabled={userSubmitting}
        showCloseButton={false}
        className="max-w-md"
        headerIcon={userModal?.decision === "REJECT" ? DANGER_HEADER_ICON : undefined}
        title={userDecision?.title ?? ""}
        description={userDecision?.consequence}
        footer={
          userModal &&
          userDecision && (
            <>
              <Button
                variant="secondary"
                disabledReason={userSubmitting ? "Đang gửi kết quả đối chiếu" : undefined}
                onClick={() => setUserModal(null)}
              >
                Hủy
              </Button>
              <Button
                variant={userDecision.variant}
                loading={userSubmitting}
                disabledReason={
                  userReasonMissing && !userSubmitting ? REASON_REQUIRED_HINT : undefined
                }
                onClick={() => void handleSubmitUserVerification()}
              >
                {userSubmitting ? userDecision.pendingLabel : userDecision.confirmLabel}
              </Button>
            </>
          )
        }
      >
        {userModal && (
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md bg-surface-sunken p-3 text-sm">
              <dt className="text-muted">Sinh viên</dt>
              <dd className="font-medium break-words text-text">{userModal.user.fullName}</dd>
              <dt className="text-muted">Email</dt>
              <dd className="break-all text-text">{userModal.user.email}</dd>
              <dt className="text-muted">Trường</dt>
              <dd className="text-text">
                {userModal.user.university
                  ? formatUniversityOption(userModal.user.university)
                  : "Chưa khai báo"}
              </dd>
              <dt className="text-muted">MSSV</dt>
              <dd className="font-mono text-text">{userModal.user.studentCode ?? "Chưa có"}</dd>
            </dl>
            {userActionError && (
              <ErrorAlert
                message={userActionError.message}
                hint={userActionError.hint}
                correlationId={userActionError.correlationId}
              />
            )}
            <ReasonField
              id={userReasonInputId}
              label="Lý do đối chiếu"
              value={userReason}
              onChange={(next) => {
                setUserReason(next);
                if (userReasonError) setUserReasonError(null);
              }}
              placeholder={
                userModal.decision === "REJECT"
                  ? "Ví dụ: MSSV không có trong danh sách của trường."
                  : "Ví dụ: Đã đối chiếu MSSV với danh sách của trường."
              }
              error={userReasonError}
              maxLength={STUDENT_VERIFICATION_REASON_MAX_LENGTH}
              disabled={userSubmitting}
            />
          </div>
        )}
      </Dialog>
    </>
  );
}
