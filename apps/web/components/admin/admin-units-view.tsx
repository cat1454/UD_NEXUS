"use client";
// Trang Thẩm định (/admin/units, SC-36): hai tab thật (role="tablist", phím mũi tên, nhớ tab trên
// đường dẫn) có số việc đang chờ; chip trạng thái có số đếm như hàng đợi duyệt quen thuộc; tải lại thì
// làm mờ bảng cũ thay vì để im; ô tìm chờ ngừng gõ 300 ms. Mỗi quyết định qua hộp thoại có lý do bắt
// buộc (nút gửi khóa kèm dòng lý do tới khi có chữ); dòng vừa xử lý ở nguyên chỗ với trạng thái mới,
// huy hiệu nảy nhẹ và thông báo kết quả nằm ngay trên bảng.
import { STUDENT_VERIFICATION_REASON_MAX_LENGTH } from "@ud-nexus/core";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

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
import {
  formatUniversityOption,
  formatVnDateTime,
  unitStatusText,
  unitTypeText,
} from "@/components/organizer/unit-labels";
import {
  adminUnitReviewFormSchema,
  adminUserVerificationFormSchema,
  type AdminUserDecision,
} from "@/lib/admin/schemas";
import type { OrganizerUnitType } from "@/lib/organizer/portal-schemas";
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
  COUNTED_UNIT_STATUSES,
  REASON_REQUIRED_HINT,
  STUDENT_STATUS_FILTERS,
  UNIT_STATUS_FILTERS,
  UNIT_REVIEW_REASON_MAX_LENGTH,
  UNVERIFIED_STUDENTS_COUNT_URL,
  adminUnitsTabHref,
  buildStudentsUrl,
  buildUnitsUrl,
  studentVerificationBadge,
  studentsEmptyCopy,
  unitDecisionCopy,
  unitStatusCountUrl,
  canAttachParentUnit,
  parentReviewText,
  unitsEmptyCopy,
  withUnitCounts,
  type AdminUnitsTab,
  type StudentStatusFilter,
  type UnitDecision,
  type UnitStatusCounts,
  type UnitStatusFilter,
} from "./admin-units-model";
import { AttachParentDialog } from "./attach-parent-dialog";
import { FeedbackNote } from "./feedback-note";
import { FilterChips } from "./filter-chips";
import { ReasonField } from "./reason-field";
import { RefreshingRegion } from "./refreshing-region";
import { useDebouncedValue } from "./use-debounced-value";

interface UniversitySummary {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly isActive?: boolean;
}

interface AdminOrganizerUnitItem {
  readonly id: string;
  readonly universityId: string | null;
  readonly university: UniversitySummary;
  readonly parentUnit: { readonly id: string; readonly name: string } | null;
  readonly name: string;
  readonly unitType: OrganizerUnitType;
  readonly contactName: string;
  readonly contactEmail: string;
  readonly evidenceUrl: string | null;
  readonly status: "PENDING" | "NEEDS_INFO" | "APPROVED" | "REJECTED";
  readonly reviewNote: string | null;
  readonly reviewedAt: string | null;
  readonly submittedAt: string;
}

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

interface PaginatedResponse<T> {
  readonly data: readonly T[];
  readonly meta: PaginationMeta;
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

interface UnitReviewModalState {
  readonly unit: AdminOrganizerUnitItem;
  readonly decision: UnitDecision;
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

const SELECT_CLASS =
  "min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-base text-text transition-colors duration-(--duration-fast) hover:border-primary";

export interface AdminUnitsViewProps {
  readonly initialTab?: AdminUnitsTab;
}

const UNIT_STATUSES = UNIT_STATUS_FILTERS.map((option) => option.value);
const DEFAULT_UNIT_STATUS: UnitStatusFilter = "PENDING";
const STUDENT_STATUSES = STUDENT_STATUS_FILTERS.map((option) => option.value);
const DEFAULT_STUDENT_STATUS: StudentStatusFilter = "UNVERIFIED";

export function AdminUnitsView({ initialTab = "units" }: AdminUnitsViewProps = {}) {
  const [activeTab, setActiveTab] = useState<AdminUnitsTab>(initialTab);
  const [studentsVisited, setStudentsVisited] = useState(initialTab === "students");
  const unitsTabRef = useRef<HTMLButtonElement | null>(null);
  const studentsTabRef = useRef<HTMLButtonElement | null>(null);
  const baseId = useId();
  const unitsTabId = `${baseId}-units-tab`;
  const studentsTabId = `${baseId}-students-tab`;
  const unitsPanelId = `${baseId}-units-panel`;
  const studentsPanelId = `${baseId}-students-panel`;

  const [universities, setUniversities] = useState<readonly UniversitySummary[]>([]);
  // Số đếm theo trạng thái cho chip hồ sơ và tab; null là chưa biết (lỗi hoặc đang tải).
  const [unitCounts, setUnitCounts] = useState<UnitStatusCounts>({});
  const [unverifiedCount, setUnverifiedCount] = useState<number | null>(null);
  const [countsToken, setCountsToken] = useState(0);

  // Tab Hồ sơ đơn vị (API-118, API-119)
  const param = useUrlParams();
  const unitStatusFilter = parseChoiceParam(
    param("unitStatus"),
    UNIT_STATUSES,
    DEFAULT_UNIT_STATUS,
  );
  const unitUniversityFilter = parseIdParam(param("unitUniversity"));
  const unitPage = parsePageParam(param("unitPage"));
  const [unitsReload, setUnitsReload] = useState(0);
  const [unitsState, setUnitsState] = useState<ListState<AdminOrganizerUnitItem> | null>(null);
  const [unitModal, setUnitModal] = useState<UnitReviewModalState | null>(null);
  const [attachTarget, setAttachTarget] = useState<AdminOrganizerUnitItem | null>(null);
  const [unitReason, setUnitReason] = useState("");
  const [unitReasonError, setUnitReasonError] = useState<string | null>(null);
  const [unitSubmitting, setUnitSubmitting] = useState(false);
  const [unitActionError, setUnitActionError] = useState<ApiProblem | null>(null);
  const [unitFeedback, setUnitFeedback] = useState<string | null>(null);
  const [poppedUnitId, setPoppedUnitId] = useState<string | null>(null);

  // Tab Xác minh sinh viên (API-120)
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

  const unitUniversitySelectId = useId();
  const studentUniversitySelectId = useId();
  const unitReasonInputId = useId();
  const userReasonInputId = useId();

  useEffect(() => {
    let active = true;
    void requestPortalJson<readonly UniversitySummary[]>("/api/v1/universities").then((res) => {
      if (active && res.ok) setUniversities(res.data);
    });
    return () => {
      active = false;
    };
  }, []);

  // Số hồ sơ theo từng trạng thái (chip lọc, tab) và số tài khoản chờ xác minh; tải lại sau mỗi quyết
  // định để con số đi cùng kết quả vừa làm. Mỗi lần chỉ hỏi 1 dòng vì chỉ cần tổng số.
  useEffect(() => {
    let active = true;
    void Promise.all([
      Promise.all(
        COUNTED_UNIT_STATUSES.map((status) =>
          requestPortalJson<PaginatedResponse<AdminOrganizerUnitItem>>(unitStatusCountUrl(status)),
        ),
      ),
      requestPortalJson<PaginatedResponse<AdminUserVerificationItem>>(
        UNVERIFIED_STUDENTS_COUNT_URL,
      ),
    ]).then(([unitResults, studentsRes]) => {
      if (!active) return;
      const next: Partial<Record<(typeof COUNTED_UNIT_STATUSES)[number], number>> = {};
      COUNTED_UNIT_STATUSES.forEach((status, index) => {
        const res = unitResults[index];
        if (res?.ok) next[status] = res.data.meta.total;
      });
      setUnitCounts(next);
      setUnverifiedCount(studentsRes.ok ? studentsRes.data.meta.total : null);
    });
    return () => {
      active = false;
    };
  }, [countsToken]);

  const unitsUrl = buildUnitsUrl({
    page: unitPage,
    status: unitStatusFilter,
    universityId: unitUniversityFilter,
  });
  const unitsKey = `${unitsUrl}#${unitsReload}`;
  const unitsLoading = unitsState?.key !== unitsKey;

  useEffect(() => {
    let active = true;
    void requestPortalJson<PaginatedResponse<AdminOrganizerUnitItem>>(unitsUrl).then((res) => {
      if (!active) return;
      if (!res.ok) {
        setUnitsState((prev) => ({
          key: unitsKey,
          items: prev?.items ?? [],
          meta: prev?.meta ?? null,
          error: res.problem,
          loaded: prev?.loaded ?? false,
        }));
        return;
      }
      const items = res.data.data ?? [];
      const meta = res.data.meta;
      // Trang hiện tại vượt quá số trang (ví dụ vừa xử lý dòng cuối) thì về trang cuối còn dữ liệu.
      if (items.length === 0 && meta.total > 0 && meta.page > meta.totalPages) {
        replaceUrlParams({ unitPage: pageParam(meta.totalPages) });
        return;
      }
      setUnitsState({ key: unitsKey, items, meta, error: null, loaded: true });
    });
    return () => {
      active = false;
    };
  }, [unitsKey, unitsUrl]);

  const studentsUrl = buildStudentsUrl({
    page: studentPage,
    status: studentStatusFilter,
    universityId: studentUniversityFilter,
    keyword: studentKeyword,
  });
  const studentsKey = `${studentsUrl}#${studentsReload}`;
  const studentsLoading = studentsState?.key !== studentsKey;

  useEffect(() => {
    if (!studentsVisited) return undefined;
    let active = true;
    void requestPortalJson<PaginatedResponse<AdminUserVerificationItem>>(studentsUrl).then(
      (res) => {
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
      },
    );
    return () => {
      active = false;
    };
  }, [studentsVisited, studentsKey, studentsUrl]);

  function selectTab(tab: AdminUnitsTab, focus = false) {
    setActiveTab(tab);
    if (tab === "students") setStudentsVisited(true);
    if (focus) (tab === "units" ? unitsTabRef : studentsTabRef).current?.focus();
    if (typeof window !== "undefined") {
      window.history.replaceState(
        null,
        "",
        adminUnitsTabHref(tab, {
          pathname: window.location.pathname,
          search: window.location.search,
        }),
      );
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const next: AdminUnitsTab =
      event.key === "Home"
        ? "units"
        : event.key === "End"
          ? "students"
          : activeTab === "units"
            ? "students"
            : "units";
    selectTab(next, true);
  }

  function openUnitReviewModal(unit: AdminOrganizerUnitItem, decision: UnitDecision) {
    setUnitModal({ unit, decision });
    setUnitReason("");
    setUnitReasonError(null);
    setUnitActionError(null);
    setUnitFeedback(null);
  }

  async function handleSubmitUnitReview() {
    if (unitModal === null) return;
    const parsed = adminUnitReviewFormSchema.safeParse({
      decision: unitModal.decision,
      reason: unitReason,
    });
    if (!parsed.success) {
      setUnitReasonError(
        parsed.error.issues[0]?.message ?? "Vui lòng nhập lý do thẩm định hợp lệ.",
      );
      return;
    }

    setUnitSubmitting(true);
    setUnitReasonError(null);
    setUnitActionError(null);
    let res;
    try {
      res = await requestPortalJson<AdminOrganizerUnitItem>(
        `/api/v1/admin/organizer-units/${unitModal.unit.id}/review`,
        { method: "PATCH", body: parsed.data },
      );
    } finally {
      setUnitSubmitting(false);
    }

    if (!res.ok) {
      setUnitActionError(res.problem);
      if (res.status === 0 || res.status === 409) setUnitsReload((n) => n + 1);
      return;
    }

    const updated = res.data;
    // Giữ dòng vừa xử lý tại chỗ với trạng thái mới để người dùng thấy kết quả; lần tải sau sẽ lọc lại.
    setUnitsState((prev) =>
      prev === null
        ? prev
        : {
            ...prev,
            items: prev.items.map((row) =>
              row.id === updated.id
                ? {
                    ...row,
                    status: updated.status,
                    reviewNote: updated.reviewNote,
                    reviewedAt: updated.reviewedAt,
                  }
                : row,
            ),
          },
    );
    setPoppedUnitId(updated.id);
    setUnitFeedback(unitDecisionCopy(unitModal.decision, unitModal.unit.name).done);
    setUnitModal(null);
    setCountsToken((n) => n + 1);
  }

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
    setCountsToken((n) => n + 1);
  }

  const unitColumns: readonly DataTableColumn<AdminOrganizerUnitItem>[] = [
    {
      key: "name",
      header: "Đơn vị",
      cell: (row) => (
        <div className="flex max-w-72 min-w-0 flex-col gap-1">
          <span className="font-medium break-words text-text">{row.name}</span>
          <span className="text-sm text-muted">
            {unitTypeText(row.unitType)} · {row.university.name}
          </span>
          {row.parentUnit ? (
            <span className="text-sm break-words text-muted">Trực thuộc {row.parentUnit.name}</span>
          ) : (
            canAttachParentUnit(row) && (
              <Button
                size="sm"
                variant="text"
                className="-ml-3 w-fit"
                onClick={() => {
                  setUnitFeedback(null);
                  setAttachTarget(row);
                }}
              >
                Gắn đơn vị quản lý<span className="sr-only"> cho {row.name}</span>
              </Button>
            )
          )}
        </div>
      ),
    },
    {
      key: "contact",
      header: "Người đại diện",
      cell: (row) => (
        <div className="flex min-w-48 flex-col gap-1 text-sm">
          <span className="text-text">{row.contactName}</span>
          <span className="text-muted [overflow-wrap:anywhere]">{row.contactEmail}</span>
          {row.evidenceUrl ? (
            <a
              href={row.evidenceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-8 w-fit items-center gap-1 whitespace-nowrap text-primary underline underline-offset-2 hover:text-primary-hover pointer-coarse:min-h-touch"
            >
              Xem minh chứng
              <span className="sr-only"> (mở tab mới)</span>
            </a>
          ) : (
            <span className="text-muted">Chưa có minh chứng</span>
          )}
        </div>
      ),
    },
    {
      key: "createdAt",
      header: "Gửi lúc",
      cell: (row) => (
        <span className="text-sm whitespace-nowrap text-muted tabular-nums">
          {formatVnDateTime(row.submittedAt)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (row) => (
        <div className="flex flex-col gap-1">
          <span
            key={row.id === poppedUnitId ? `${row.status}-pop` : row.status}
            className={cx("w-fit", row.id === poppedUnitId && "ui-pop")}
          >
            <StatusBadge status={row.status} label={unitStatusText(row.status)} />
          </span>
          {row.reviewNote && row.status !== "PENDING" && (
            <span className="text-sm break-words text-muted">Ghi chú: {row.reviewNote}</span>
          )}
          {row.status === "PENDING" && row.parentUnit && (
            <span className="text-sm break-words text-muted">
              {parentReviewText(row.parentUnit.name, row.submittedAt)}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: "Thao tác",
      cell: (row) =>
        row.status === "PENDING" ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => openUnitReviewModal(row, "NEEDS_INFO")}
            >
              Yêu cầu bổ sung<span className="sr-only"> {row.name}</span>
            </Button>
            <Button
              size="sm"
              variant="danger-outline"
              onClick={() => openUnitReviewModal(row, "REJECT")}
            >
              Từ chối<span className="sr-only"> {row.name}</span>
            </Button>
            <Button size="sm" variant="primary" onClick={() => openUnitReviewModal(row, "APPROVE")}>
              Duyệt<span className="sr-only"> {row.name}</span>
            </Button>
          </div>
        ) : row.status === "NEEDS_INFO" ? (
          <span className="flex items-start gap-1 text-sm text-muted">
            <Icon name="clock" className="mt-1 shrink-0" />
            Chờ đơn vị gửi lại hồ sơ
          </span>
        ) : (
          <span className="text-sm text-muted">
            {row.reviewedAt ? `Xử lý lúc ${formatVnDateTime(row.reviewedAt)}` : "Đã xử lý"}
          </span>
        ),
    },
  ];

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

  const unitsEmpty = unitsEmptyCopy(unitStatusFilter, unitUniversityFilter !== "");
  const studentsEmpty = studentsEmptyCopy(studentStatusFilter, {
    keyword: studentKeyword,
    filteredBySchool: studentUniversityFilter !== "",
  });

  const unitDecision = unitModal ? unitDecisionCopy(unitModal.decision, unitModal.unit.name) : null;
  const userDecision = userModal ? USER_DECISION_META[userModal.decision] : null;

  const universityOptions = universities.map((uni) => (
    <option key={uni.id} value={uni.id}>
      {formatUniversityOption(uni)}
    </option>
  ));

  const tabClass =
    "-mb-px inline-flex min-h-touch items-center gap-2 border-b-2 border-transparent px-4 font-medium text-muted transition-colors duration-(--duration-fast) hover:text-text aria-selected:border-primary aria-selected:text-primary";

  // Số việc chờ trên tab: ô số xám trung tính (không phải huy hiệu trạng thái, không dùng màu xanh).
  function renderCount(count: number | null | undefined) {
    if (count === null || count === undefined || count <= 0) return null;
    return (
      // Tên của tab là chữ hiển thị cộng số này (axe label-content-name-mismatch), " chờ" chỉ cho
      // trình đọc màn hình: "Hồ sơ đơn vị 3 chờ".
      <span
        key={count}
        className="ui-pop inline-flex min-w-6 items-center justify-center rounded-full bg-surface-sunken px-2 text-sm text-text tabular-nums"
      >
        <span className="sr-only"> </span>
        {count}
        <span className="sr-only"> chờ</span>
      </span>
    );
  }

  const pendingUnits = unitCounts.PENDING ?? null;
  const unitChipOptions = withUnitCounts(unitCounts);
  const studentChipOptions = STUDENT_STATUS_FILTERS.map((option) =>
    option.value === "UNVERIFIED" && unverifiedCount !== null
      ? { ...option, count: unverifiedCount }
      : option,
  );
  const unitReasonMissing = unitReason.trim() === "";
  const userReasonMissing = userReason.trim() === "";

  return (
    <div className="flex flex-col gap-6">
      <header className="ui-enter flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-text">Thẩm định</h1>
        <p className="text-muted">
          Duyệt hồ sơ đơn vị tổ chức và tài khoản sinh viên dùng email cá nhân. Mỗi quyết định cần
          ghi lý do. Người gửi hồ sơ nhận thông báo kết quả và xem được lý do khi bị từ chối. Dòng
          vừa xử lý giữ nguyên chỗ để bạn thấy kết quả, lần tải sau mới sắp lại theo bộ lọc.
        </p>
      </header>

      <div className="flex flex-col gap-5">
        <div
          role="tablist"
          aria-label="Việc cần thẩm định"
          className="flex flex-wrap gap-1 border-b border-border"
        >
          <button
            ref={unitsTabRef}
            id={unitsTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === "units"}
            aria-controls={unitsPanelId}
            tabIndex={activeTab === "units" ? 0 : -1}
            className={tabClass}
            onClick={() => selectTab("units")}
            onKeyDown={handleTabKeyDown}
          >
            Hồ sơ đơn vị
            {renderCount(pendingUnits)}
          </button>
          <button
            ref={studentsTabRef}
            id={studentsTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === "students"}
            aria-controls={studentsPanelId}
            tabIndex={activeTab === "students" ? 0 : -1}
            className={tabClass}
            onClick={() => selectTab("students")}
            onKeyDown={handleTabKeyDown}
          >
            Xác minh sinh viên
            {renderCount(unverifiedCount)}
          </button>
        </div>

        <section
          id={unitsPanelId}
          role="tabpanel"
          aria-labelledby={unitsTabId}
          hidden={activeTab !== "units"}
          className="flex flex-col gap-4"
        >
          {activeTab === "units" && (
            <>
              <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 shadow-sm lg:flex-row lg:items-end lg:justify-between">
                <FilterChips
                  legend="Trạng thái hồ sơ"
                  options={unitChipOptions}
                  value={unitStatusFilter}
                  onChange={(value) => {
                    replaceUrlParams({
                      unitStatus: choiceParam(value, DEFAULT_UNIT_STATUS),
                      unitPage: "",
                    });
                    setUnitFeedback(null);
                    setPoppedUnitId(null);
                  }}
                />
                <div className="flex flex-col gap-1 lg:w-72">
                  <label htmlFor={unitUniversitySelectId} className="font-medium text-text">
                    Trường
                  </label>
                  <select
                    id={unitUniversitySelectId}
                    value={unitUniversityFilter}
                    onChange={(event) => {
                      replaceUrlParams({ unitUniversity: event.target.value, unitPage: "" });
                      setUnitFeedback(null);
                      setPoppedUnitId(null);
                    }}
                    className={SELECT_CLASS}
                  >
                    <option value="">Tất cả trường</option>
                    {universityOptions}
                  </select>
                </div>
              </div>

              {unitFeedback && (
                <FeedbackNote onDismiss={() => setUnitFeedback(null)}>{unitFeedback}</FeedbackNote>
              )}

              {unitsState?.error && !unitsLoading ? (
                <ErrorAlert
                  title="Không tải được danh sách hồ sơ"
                  message={unitsState.error.message}
                  hint={unitsState.error.hint}
                  correlationId={unitsState.error.correlationId}
                  onRetry={() => setUnitsReload((n) => n + 1)}
                />
              ) : unitsState === null || !unitsState.loaded ? (
                <LoadingSkeleton variant="table" count={4} label="Đang tải hồ sơ đơn vị" />
              ) : (
                <RefreshingRegion refreshing={unitsLoading} label="Đang cập nhật danh sách…">
                  {unitsState.items.length === 0 ? (
                    <EmptyState
                      headingLevel={2}
                      className="ui-enter"
                      icon={unitStatusFilter === "PENDING" ? "check" : "inbox"}
                      title={unitsEmpty.title}
                      description={unitsEmpty.description}
                      action={
                        unitStatusFilter !== "" || unitUniversityFilter !== "" ? (
                          <Button
                            variant="secondary"
                            onClick={() => {
                              replaceUrlParams({
                                unitStatus: choiceParam("", DEFAULT_UNIT_STATUS),
                                unitUniversity: "",
                                unitPage: "",
                              });
                            }}
                          >
                            Xem tất cả hồ sơ
                          </Button>
                        ) : undefined
                      }
                    />
                  ) : (
                    <div className="ui-enter">
                      <DataTable
                        caption="Hồ sơ đơn vị tổ chức"
                        hideCaption
                        columns={unitColumns}
                        rows={unitsState.items}
                        rowKey={(row) => row.id}
                      />
                    </div>
                  )}
                </RefreshingRegion>
              )}
              {!unitsState?.error && unitsState?.meta && (
                <PaginationControls
                  meta={unitsState.meta}
                  ariaLabel="Phân trang hồ sơ đơn vị tổ chức"
                  itemLabel="hồ sơ"
                  loading={unitsLoading}
                  onPageChange={(nextPage) => replaceUrlParams({ unitPage: pageParam(nextPage) })}
                />
              )}
            </>
          )}
        </section>

        <section
          id={studentsPanelId}
          role="tabpanel"
          aria-labelledby={studentsTabId}
          hidden={activeTab !== "students"}
          className="flex flex-col gap-4"
        >
          {activeTab === "students" && (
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
                  <div className="flex flex-col gap-1">
                    <label htmlFor={studentUniversitySelectId} className="font-medium text-text">
                      Trường
                    </label>
                    <select
                      id={studentUniversitySelectId}
                      value={studentUniversityFilter}
                      onChange={(event) => {
                        replaceUrlParams({
                          studentUniversity: event.target.value,
                          studentPage: "",
                        });
                        setStudentFeedback(null);
                        setPoppedUserId(null);
                      }}
                      className={SELECT_CLASS}
                    >
                      <option value="">Tất cả trường</option>
                      {universityOptions}
                    </select>
                  </div>
                </div>
              </div>

              {studentFeedback && (
                <FeedbackNote onDismiss={() => setStudentFeedback(null)}>
                  {studentFeedback}
                </FeedbackNote>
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
                        studentStatusFilter === "UNVERIFIED" && studentKeyword === ""
                          ? "check"
                          : "inbox"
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
                  onPageChange={(nextPage) =>
                    replaceUrlParams({ studentPage: pageParam(nextPage) })
                  }
                />
              )}
            </>
          )}
        </section>
      </div>

      <Dialog
        open={unitModal !== null}
        onClose={() => {
          if (!unitSubmitting) setUnitModal(null);
        }}
        closeDisabled={unitSubmitting}
        showCloseButton={false}
        className="max-w-md"
        headerIcon={unitModal?.decision === "REJECT" ? DANGER_HEADER_ICON : undefined}
        title={unitDecision?.title ?? ""}
        description={unitDecision?.consequence}
        footer={
          unitModal &&
          unitDecision && (
            <>
              <Button
                variant="secondary"
                disabledReason={unitSubmitting ? "Đang gửi quyết định" : undefined}
                onClick={() => setUnitModal(null)}
              >
                Hủy
              </Button>
              <Button
                variant={unitDecision.variant}
                loading={unitSubmitting}
                disabledReason={
                  unitReasonMissing && !unitSubmitting ? REASON_REQUIRED_HINT : undefined
                }
                onClick={() => void handleSubmitUnitReview()}
              >
                {unitSubmitting ? unitDecision.pendingLabel : unitDecision.confirmLabel}
              </Button>
            </>
          )
        }
      >
        {unitModal && unitDecision && (
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md bg-surface-sunken p-3 text-sm">
              <dt className="text-muted">Đơn vị</dt>
              <dd className="font-medium break-words text-text">{unitModal.unit.name}</dd>
              <dt className="text-muted">Trường</dt>
              <dd className="text-text">{unitModal.unit.university.name}</dd>
              <dt className="text-muted">Loại</dt>
              <dd className="text-text">{unitTypeText(unitModal.unit.unitType)}</dd>
              <dt className="text-muted">Đại diện</dt>
              <dd className="break-all text-text">
                {unitModal.unit.contactName} · {unitModal.unit.contactEmail}
              </dd>
            </dl>
            {unitActionError && (
              <ErrorAlert
                message={unitActionError.message}
                hint={unitActionError.hint}
                correlationId={unitActionError.correlationId}
              />
            )}
            <ReasonField
              id={unitReasonInputId}
              label={unitDecision.reasonLabel}
              value={unitReason}
              onChange={(next) => {
                setUnitReason(next);
                if (unitReasonError) setUnitReasonError(null);
              }}
              placeholder={unitDecision.placeholder}
              error={unitReasonError}
              maxLength={UNIT_REVIEW_REASON_MAX_LENGTH}
              disabled={unitSubmitting}
            />
          </div>
        )}
      </Dialog>

      {attachTarget && (
        <AttachParentDialog
          unit={attachTarget}
          onClose={() => setAttachTarget(null)}
          onAttached={(parentName) => {
            setUnitFeedback(`${attachTarget.name} giờ trực thuộc ${parentName}.`);
            setAttachTarget(null);
            setUnitsReload((n) => n + 1);
          }}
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
    </div>
  );
}
