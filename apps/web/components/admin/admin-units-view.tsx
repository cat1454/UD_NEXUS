"use client";

import { useCallback, useEffect, useId, useState } from "react";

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
import {
  UNIT_STATUS_LABELS,
  UNIT_TYPE_LABELS,
  VERIFICATION_STATUS_LABELS,
  adminUnitReviewFormSchema,
  adminUserVerificationFormSchema,
  type AdminUserDecision,
  type UnitReviewDecision,
} from "@/lib/admin/schemas";
import { requestPortalJson, type ApiProblem, type PaginationMeta } from "@/lib/portal/api-client";

interface UniversitySummary {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly isActive?: boolean;
}

interface AdminOrganizerUnitItem {
  readonly id: string;
  readonly universityId: string;
  readonly university: UniversitySummary;
  readonly name: string;
  readonly unitType: string;
  readonly contactName: string;
  readonly contactEmail: string;
  readonly evidenceUrl: string | null;
  readonly status: "PENDING" | "NEEDS_INFO" | "APPROVED" | "REJECTED";
  readonly reviewNote: string | null;
  readonly reviewedAt: string | null;
  readonly createdAt: string;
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

type ActiveTab = "units" | "students";

interface UnitReviewModalState {
  readonly unit: AdminOrganizerUnitItem;
  readonly decision: UnitReviewDecision;
}

interface UserVerificationModalState {
  readonly user: AdminUserVerificationItem;
  readonly decision: AdminUserDecision;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

const UNIT_DECISION_META: Readonly<
  Record<UnitReviewDecision, { title: string; confirmLabel: string; variant: "primary" | "danger" }>
> = {
  APPROVE: {
    title: "Phê duyệt hồ sơ đơn vị tổ chức",
    confirmLabel: "Phê duyệt đơn vị",
    variant: "primary",
  },
  NEEDS_INFO: {
    title: "Yêu cầu bổ sung hồ sơ đơn vị",
    confirmLabel: "Gửi yêu cầu bổ sung",
    variant: "primary",
  },
  REJECT: {
    title: "Từ chối hồ sơ đơn vị tổ chức",
    confirmLabel: "Từ chối đơn vị",
    variant: "danger",
  },
};

const USER_DECISION_META: Readonly<
  Record<AdminUserDecision, { title: string; confirmLabel: string; variant: "primary" | "danger" }>
> = {
  VERIFY: {
    title: "Xác minh tài khoản sinh viên",
    confirmLabel: "Xác nhận sinh viên",
    variant: "primary",
  },
  REJECT: {
    title: "Từ chối xác minh sinh viên",
    confirmLabel: "Từ chối sinh viên",
    variant: "danger",
  },
};

export function AdminUnitsView() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("units");

  // Danh sách trường thành viên cho bộ lọc
  const [universities, setUniversities] = useState<readonly UniversitySummary[]>([]);

  // State tab Hồ sơ đơn vị (API-118, API-119)
  const [unitStatusFilter, setUnitStatusFilter] = useState<string>("PENDING");
  const [unitUniversityFilter, setUnitUniversityFilter] = useState<string>("");
  const [unitPage, setUnitPage] = useState<number>(1);
  const [unitsMeta, setUnitsMeta] = useState<PaginationMeta | null>(null);
  const [units, setUnits] = useState<readonly AdminOrganizerUnitItem[]>([]);
  const [unitsLoading, setUnitsLoading] = useState(true);
  const [unitsError, setUnitsError] = useState<ApiProblem | null>(null);
  const [unitModal, setUnitModal] = useState<UnitReviewModalState | null>(null);
  const [unitReason, setUnitReason] = useState("");
  const [unitReasonError, setUnitReasonError] = useState<string | null>(null);
  const [unitSubmitting, setUnitSubmitting] = useState(false);
  const [unitActionError, setUnitActionError] = useState<ApiProblem | null>(null);
  const [unitFeedback, setUnitFeedback] = useState<string | null>(null);

  // State tab Xác minh sinh viên (API-120)
  const [studentStatusFilter, setStudentStatusFilter] = useState<string>("UNVERIFIED");
  const [studentUniversityFilter, setStudentUniversityFilter] = useState<string>("");
  const [studentKeyword, setStudentKeyword] = useState<string>("");
  const [studentPage, setStudentPage] = useState<number>(1);
  const [studentsMeta, setStudentsMeta] = useState<PaginationMeta | null>(null);
  const [students, setStudents] = useState<readonly AdminUserVerificationItem[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState<ApiProblem | null>(null);
  const [userModal, setUserModal] = useState<UserVerificationModalState | null>(null);
  const [userReason, setUserReason] = useState("");
  const [userReasonError, setUserReasonError] = useState<string | null>(null);
  const [userSubmitting, setUserSubmitting] = useState(false);
  const [userActionError, setUserActionError] = useState<ApiProblem | null>(null);
  const [studentFeedback, setStudentFeedback] = useState<string | null>(null);

  const unitStatusSelectId = useId();
  const unitUniversitySelectId = useId();
  const unitReasonInputId = useId();
  const studentStatusSelectId = useId();
  const studentUniversitySelectId = useId();
  const userReasonInputId = useId();

  useEffect(() => {
    let active = true;
    void requestPortalJson<readonly UniversitySummary[]>("/api/v1/universities").then((res) => {
      if (active && res.ok) {
        setUniversities(res.data);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const buildUnitsUrl = useCallback(
    (page: number) => {
      const params = new URLSearchParams({ page: String(page), size: "50" });
      if (unitStatusFilter) params.set("status", unitStatusFilter);
      if (unitUniversityFilter) params.set("universityId", unitUniversityFilter);
      return `/api/v1/admin/organizer-units?${params.toString()}`;
    },
    [unitStatusFilter, unitUniversityFilter],
  );

  const loadUnits = useCallback(
    async (page = unitPage, allowFallback = true) => {
      setUnitsLoading(true);
      setUnitsError(null);
      try {
        const res = await requestPortalJson<PaginatedResponse<AdminOrganizerUnitItem>>(
          buildUnitsUrl(page),
        );
        if (!res.ok) {
          setUnitsError(res.problem);
          return;
        }
        const items = res.data.data ?? [];
        const meta = res.data.meta;
        if (allowFallback && items.length === 0 && meta.total > 0 && page > meta.totalPages) {
          const lastPage = Math.max(1, meta.totalPages);
          setUnitPage(lastPage);
          await loadUnits(lastPage, false);
          return;
        }
        setUnits(items);
        setUnitsMeta(meta);
        setUnitPage(meta.page);
      } finally {
        setUnitsLoading(false);
      }
    },
    [buildUnitsUrl, unitPage],
  );

  const buildStudentsUrl = useCallback(
    (page: number) => {
      const params = new URLSearchParams({ page: String(page), size: "50" });
      if (studentStatusFilter) params.set("verificationStatus", studentStatusFilter);
      if (studentUniversityFilter) params.set("universityId", studentUniversityFilter);
      if (studentKeyword.trim()) params.set("keyword", studentKeyword.trim());
      return `/api/v1/admin/users?${params.toString()}`;
    },
    [studentStatusFilter, studentUniversityFilter, studentKeyword],
  );

  const loadStudents = useCallback(
    async (page = studentPage, allowFallback = true) => {
      setStudentsLoading(true);
      setStudentsError(null);
      try {
        const res = await requestPortalJson<PaginatedResponse<AdminUserVerificationItem>>(
          buildStudentsUrl(page),
        );
        if (!res.ok) {
          setStudentsError(res.problem);
          return;
        }
        const items = res.data.data ?? [];
        const meta = res.data.meta;
        if (allowFallback && items.length === 0 && meta.total > 0 && page > meta.totalPages) {
          const lastPage = Math.max(1, meta.totalPages);
          setStudentPage(lastPage);
          await loadStudents(lastPage, false);
          return;
        }
        setStudents(items);
        setStudentsMeta(meta);
        setStudentPage(meta.page);
      } finally {
        setStudentsLoading(false);
      }
    },
    [buildStudentsUrl, studentPage],
  );

  useEffect(() => {
    let active = true;
    void requestPortalJson<PaginatedResponse<AdminOrganizerUnitItem>>(buildUnitsUrl(unitPage)).then(
      (res) => {
        if (!active) return;
        if (res.ok) {
          setUnits(res.data.data ?? []);
          setUnitsMeta(res.data.meta);
          setUnitsError(null);
        } else {
          setUnitsError(res.problem);
        }
        setUnitsLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [buildUnitsUrl, unitPage]);

  useEffect(() => {
    if (activeTab !== "students") return;
    let active = true;
    void requestPortalJson<PaginatedResponse<AdminUserVerificationItem>>(
      buildStudentsUrl(studentPage),
    ).then((res) => {
      if (!active) return;
      if (res.ok) {
        setStudents(res.data.data ?? []);
        setStudentsMeta(res.data.meta);
        setStudentsError(null);
      } else {
        setStudentsError(res.problem);
      }
      setStudentsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [activeTab, buildStudentsUrl, studentPage]);

  function openUnitReviewModal(unit: AdminOrganizerUnitItem, decision: UnitReviewDecision) {
    setUnitModal({ unit, decision });
    setUnitReason("");
    setUnitReasonError(null);
    setUnitActionError(null);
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
        {
          method: "PATCH",
          body: parsed.data,
        },
      );
    } finally {
      setUnitSubmitting(false);
    }

    if (!res.ok) {
      setUnitActionError(res.problem);
      if (res.status === 0) {
        void loadUnits(unitPage);
      }
      return;
    }

    setUnitFeedback(
      `Đã cập nhật trạng thái đơn vị "${unitModal.unit.name}" (${UNIT_STATUS_LABELS[res.data.status]?.label ?? res.data.status}).`,
    );
    setUnitModal(null);
    await loadUnits(unitPage);
  }

  function openUserVerificationModal(user: AdminUserVerificationItem, decision: AdminUserDecision) {
    setUserModal({ user, decision });
    setUserReason("");
    setUserReasonError(null);
    setUserActionError(null);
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
      if (res.status === 0) {
        void loadStudents(studentPage);
      }
      return;
    }

    setStudentFeedback(
      parsed.data.decision === "VERIFY"
        ? `Đã xác minh thủ công sinh viên ${userModal.user.fullName}.`
        : `Đã từ chối xác minh sinh viên ${userModal.user.fullName} và ghi nhận lý do.`,
    );
    if (parsed.data.decision === "REJECT") {
      setStudents((rows) =>
        rows.map((row) =>
          row.id === userModal.user.id ? { ...row, awaitingIdentityUpdate: true } : row,
        ),
      );
    }
    setUserModal(null);
    await loadStudents(studentPage);
  }

  const unitColumns: readonly DataTableColumn<AdminOrganizerUnitItem>[] = [
    {
      key: "name",
      header: "Đơn vị tổ chức",
      cell: (row) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium text-text">{row.name}</span>
          <span className="text-sm text-muted">
            {UNIT_TYPE_LABELS[row.unitType] ?? row.unitType} · {row.university.code}
          </span>
        </div>
      ),
    },
    {
      key: "contact",
      header: "Người đại diện & minh chứng",
      cell: (row) => (
        <div className="flex flex-col gap-0.5 text-sm">
          <span>{row.contactName}</span>
          <span className="text-muted">{row.contactEmail}</span>
          {row.evidenceUrl ? (
            <a
              href={row.evidenceUrl}
              target="_blank"
              rel="noreferrer"
              className="text-primary underline underline-offset-2"
            >
              Xem minh chứng
            </a>
          ) : (
            <span className="text-muted">Không có liên kết minh chứng</span>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (row) => {
        const meta = UNIT_STATUS_LABELS[row.status] ?? { label: row.status, status: row.status };
        return (
          <div className="flex flex-col gap-1">
            <StatusBadge status={meta.status} label={meta.label} />
            {row.reviewNote && (
              <span className="text-xs text-muted">Ghi chú: {row.reviewNote}</span>
            )}
          </div>
        );
      },
    },
    {
      key: "createdAt",
      header: "Ngày gửi",
      cell: (row) => <span className="text-sm text-muted">{formatDateTime(row.createdAt)}</span>,
    },
    {
      key: "actions",
      header: "Thao tác",
      cell: (row) =>
        row.status === "PENDING" ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => openUnitReviewModal(row, "APPROVE")}
            >
              Phê duyệt
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => openUnitReviewModal(row, "NEEDS_INFO")}
            >
              Yêu cầu bổ sung
            </Button>
            <Button
              type="button"
              size="sm"
              variant="danger"
              onClick={() => openUnitReviewModal(row, "REJECT")}
            >
              Từ chối
            </Button>
          </div>
        ) : (
          <span className="text-sm text-muted">
            {row.reviewedAt ? `Đã xử lý ${formatDateTime(row.reviewedAt)}` : "Đã xử lý"}
          </span>
        ),
    },
  ];

  const studentColumns: readonly DataTableColumn<AdminUserVerificationItem>[] = [
    {
      key: "student",
      header: "Sinh viên",
      cell: (row) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium text-text">{row.fullName}</span>
          <span className="text-sm text-muted">{row.email}</span>
        </div>
      ),
    },
    {
      key: "identity",
      header: "Trường & MSSV",
      cell: (row) => (
        <div className="flex flex-col gap-0.5 text-sm">
          <span>
            {row.university ? `${row.university.code} · ${row.university.name}` : "Chưa khai báo"}
          </span>
          <span className="font-mono text-muted">MSSV: {row.studentCode ?? "—"}</span>
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái xác minh",
      cell: (row) => {
        if (row.awaitingIdentityUpdate) {
          return <StatusBadge status="NEEDS_INFO" label="Đã từ chối · Chờ cập nhật" />;
        }
        const meta = VERIFICATION_STATUS_LABELS[row.verificationStatus] ?? {
          label: row.verificationStatus,
          status: row.verificationStatus,
        };
        return <StatusBadge status={meta.status} label={meta.label} />;
      },
    },
    {
      key: "actions",
      header: "Thao tác",
      cell: (row) =>
        row.awaitingIdentityUpdate ? (
          <span className="text-sm text-muted">Chờ sinh viên đổi trường hoặc MSSV</span>
        ) : row.verificationStatus === "UNVERIFIED" ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => openUserVerificationModal(row, "VERIFY")}
            >
              Xác nhận
            </Button>
            <Button
              type="button"
              size="sm"
              variant="danger"
              onClick={() => openUserVerificationModal(row, "REJECT")}
            >
              Từ chối
            </Button>
          </div>
        ) : (
          <span className="text-sm text-muted">
            {row.verifiedAt ? `Đã xác minh ${formatDateTime(row.verifiedAt)}` : "Đã xác minh"}
          </span>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-text">Thẩm định đơn vị và xác minh tài khoản</h1>
        <p className="text-muted">
          Phê duyệt hồ sơ đơn vị tổ chức (CLB, Đoàn - Hội, Khoa, Trường) và đối chiếu tài khoản sinh
          viên dùng email cá nhân. Mọi quyết định đều yêu cầu ghi rõ lý do.
        </p>
      </header>

      <div
        role="tablist"
        aria-label="Phân hệ thẩm định"
        className="flex flex-wrap gap-2 border-b border-border pb-3"
      >
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "units"}
          variant={activeTab === "units" ? "primary" : "secondary"}
          onClick={() => setActiveTab("units")}
        >
          Hồ sơ đơn vị tổ chức
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "students"}
          variant={activeTab === "students" ? "primary" : "secondary"}
          onClick={() => setActiveTab("students")}
        >
          Xác minh sinh viên (email cá nhân)
        </Button>
      </div>

      {activeTab === "units" ? (
        <section aria-label="Hàng đợi hồ sơ đơn vị" className="flex flex-col gap-4">
          <Card title="Bộ lọc hồ sơ đơn vị" className="p-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={unitStatusSelectId} className="text-sm font-medium text-text">
                  Trạng thái hồ sơ
                </label>
                <select
                  id={unitStatusSelectId}
                  value={unitStatusFilter}
                  onChange={(e) => {
                    setUnitStatusFilter(e.target.value);
                    setUnitPage(1);
                  }}
                  className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-text"
                >
                  <option value="">Tất cả trạng thái</option>
                  <option value="PENDING">Chờ thẩm định</option>
                  <option value="NEEDS_INFO">Cần bổ sung</option>
                  <option value="APPROVED">Đã phê duyệt</option>
                  <option value="REJECTED">Đã từ chối</option>
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor={unitUniversitySelectId} className="text-sm font-medium text-text">
                  Trường thành viên
                </label>
                <select
                  id={unitUniversitySelectId}
                  value={unitUniversityFilter}
                  onChange={(e) => {
                    setUnitUniversityFilter(e.target.value);
                    setUnitPage(1);
                  }}
                  className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-text"
                >
                  <option value="">Tất cả trường</option>
                  {universities.map((uni) => (
                    <option key={uni.id} value={uni.id}>
                      {uni.code} — {uni.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </Card>

          {unitFeedback && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-md border border-success/40 bg-success-subtle px-4 py-3 text-sm text-text"
            >
              {unitFeedback}
            </div>
          )}

          {unitsError ? (
            <ErrorAlert
              title="Không tải được danh sách đơn vị"
              message={unitsError.message}
              hint={unitsError.hint}
              correlationId={unitsError.correlationId}
              onRetry={() => void loadUnits()}
            />
          ) : unitsLoading ? (
            <LoadingSkeleton variant="table" count={4} />
          ) : units.length === 0 ? (
            <EmptyState
              title="Không có hồ sơ chờ"
              description="Chưa có hồ sơ đơn vị tổ chức nào khớp bộ lọc hiện tại."
            />
          ) : (
            <DataTable
              caption="Danh sách hồ sơ đơn vị tổ chức"
              columns={unitColumns}
              rows={units}
              rowKey={(row) => row.id}
            />
          )}
          {!unitsLoading && !unitsError && unitsMeta !== null && (
            <PaginationControls
              meta={unitsMeta}
              ariaLabel="Phân trang hồ sơ đơn vị tổ chức"
              itemLabel="hồ sơ"
              loading={unitsLoading}
              onPageChange={(nextPage) => setUnitPage(nextPage)}
            />
          )}
        </section>
      ) : (
        <section aria-label="Xác minh tài khoản sinh viên" className="flex flex-col gap-4">
          <Card title="Bộ lọc tài khoản sinh viên" className="p-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={studentStatusSelectId} className="text-sm font-medium text-text">
                  Trạng thái xác minh
                </label>
                <select
                  id={studentStatusSelectId}
                  value={studentStatusFilter}
                  onChange={(e) => {
                    setStudentStatusFilter(e.target.value);
                    setStudentPage(1);
                  }}
                  className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-text"
                >
                  <option value="">Tất cả trạng thái</option>
                  <option value="UNVERIFIED">Chưa xác minh</option>
                  <option value="MANUALLY_VERIFIED">Đã xác minh thủ công</option>
                  <option value="DOMAIN_VERIFIED">Xác thực theo tên miền</option>
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={studentUniversitySelectId}
                  className="text-sm font-medium text-text"
                >
                  Trường thành viên
                </label>
                <select
                  id={studentUniversitySelectId}
                  value={studentUniversityFilter}
                  onChange={(e) => {
                    setStudentUniversityFilter(e.target.value);
                    setStudentPage(1);
                  }}
                  className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-text"
                >
                  <option value="">Tất cả trường</option>
                  {universities.map((uni) => (
                    <option key={uni.id} value={uni.id}>
                      {uni.code} — {uni.name}
                    </option>
                  ))}
                </select>
              </div>
              <TextField
                label="Tìm theo tên, email hoặc MSSV"
                value={studentKeyword}
                onChange={(e) => {
                  setStudentKeyword(e.target.value);
                  setStudentPage(1);
                }}
                placeholder="Nhập họ tên, email hoặc MSSV..."
              />
            </div>
          </Card>

          {studentFeedback && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-md border border-success/40 bg-success-subtle px-4 py-3 text-sm text-text"
            >
              {studentFeedback}
            </div>
          )}

          {studentsError ? (
            <ErrorAlert
              title="Không tải được danh sách sinh viên"
              message={studentsError.message}
              hint={studentsError.hint}
              correlationId={studentsError.correlationId}
              onRetry={() => void loadStudents()}
            />
          ) : studentsLoading ? (
            <LoadingSkeleton variant="table" count={4} />
          ) : students.length === 0 ? (
            <EmptyState
              title="Không có tài khoản sinh viên phù hợp"
              description="Không tìm thấy hồ sơ sinh viên nào khớp tiêu chí lọc hiện tại."
            />
          ) : (
            <DataTable
              caption="Danh sách sinh viên đối chiếu danh tính"
              columns={studentColumns}
              rows={students}
              rowKey={(row) => row.id}
            />
          )}
          {!studentsLoading && !studentsError && studentsMeta !== null && (
            <PaginationControls
              meta={studentsMeta}
              ariaLabel="Phân trang tài khoản sinh viên"
              itemLabel="tài khoản"
              loading={studentsLoading}
              onPageChange={(nextPage) => setStudentPage(nextPage)}
            />
          )}
        </section>
      )}

      <Dialog
        open={unitModal !== null}
        onClose={() => !unitSubmitting && setUnitModal(null)}
        closeDisabled={unitSubmitting}
        title={unitModal ? UNIT_DECISION_META[unitModal.decision].title : ""}
        description={
          unitModal
            ? `Đơn vị: ${unitModal.unit.name} (${unitModal.unit.university.code}). Lý do thẩm định sẽ được gửi thông báo và lưu nhật ký kiểm toán.`
            : undefined
        }
        footer={
          unitModal && (
            <>
              <Button
                type="button"
                variant="secondary"
                disabledReason={unitSubmitting ? "Đang gửi quyết định thẩm định" : undefined}
                onClick={() => setUnitModal(null)}
              >
                Hủy
              </Button>
              <Button
                type="button"
                variant={UNIT_DECISION_META[unitModal.decision].variant}
                loading={unitSubmitting}
                onClick={() => void handleSubmitUnitReview()}
              >
                {unitSubmitting
                  ? "Đang xử lý..."
                  : UNIT_DECISION_META[unitModal.decision].confirmLabel}
              </Button>
            </>
          )
        }
      >
        <div className="flex flex-col gap-3">
          {unitActionError && (
            <ErrorAlert
              message={unitActionError.message}
              hint={unitActionError.hint}
              correlationId={unitActionError.correlationId}
            />
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={unitReasonInputId} className="text-sm font-medium text-text">
              Lý do thẩm định <span className="text-danger">*</span>
            </label>
            <textarea
              id={unitReasonInputId}
              rows={4}
              value={unitReason}
              onChange={(e) => {
                setUnitReason(e.target.value);
                if (unitReasonError) setUnitReasonError(null);
              }}
              placeholder={
                unitModal?.decision === "REJECT"
                  ? "Nêu rõ lý do từ chối hồ sơ (bắt buộc)..."
                  : unitModal?.decision === "NEEDS_INFO"
                    ? "Nêu rõ thông tin hoặc minh chứng cần bổ sung..."
                    : "Ghi nhận lý do phê duyệt hồ sơ..."
              }
              aria-invalid={unitReasonError !== null}
              aria-describedby={unitReasonError ? `${unitReasonInputId}-error` : undefined}
              className="w-full rounded-md border border-border-control bg-surface p-3 text-text"
            />
            {unitReasonError && (
              <p id={`${unitReasonInputId}-error`} role="alert" className="text-sm text-danger">
                {unitReasonError}
              </p>
            )}
          </div>
        </div>
      </Dialog>

      <Dialog
        open={userModal !== null}
        onClose={() => !userSubmitting && setUserModal(null)}
        closeDisabled={userSubmitting}
        title={userModal ? USER_DECISION_META[userModal.decision].title : ""}
        description={
          userModal
            ? `Sinh viên: ${userModal.user.fullName} — MSSV: ${userModal.user.studentCode ?? "Chưa có"} (${userModal.user.university?.code ?? "Chưa khai báo trường"}).`
            : undefined
        }
        footer={
          userModal && (
            <>
              <Button
                type="button"
                variant="secondary"
                disabledReason={userSubmitting ? "Đang gửi kết quả đối chiếu" : undefined}
                onClick={() => setUserModal(null)}
              >
                Hủy
              </Button>
              <Button
                type="button"
                variant={USER_DECISION_META[userModal.decision].variant}
                loading={userSubmitting}
                onClick={() => void handleSubmitUserVerification()}
              >
                {userSubmitting
                  ? "Đang xử lý..."
                  : USER_DECISION_META[userModal.decision].confirmLabel}
              </Button>
            </>
          )
        }
      >
        <div className="flex flex-col gap-3">
          {userActionError && (
            <ErrorAlert
              message={userActionError.message}
              hint={userActionError.hint}
              correlationId={userActionError.correlationId}
            />
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={userReasonInputId} className="text-sm font-medium text-text">
              Lý do đối chiếu <span className="text-danger">*</span>
            </label>
            <textarea
              id={userReasonInputId}
              rows={4}
              value={userReason}
              onChange={(e) => {
                setUserReason(e.target.value);
                if (userReasonError) setUserReasonError(null);
              }}
              placeholder={
                userModal?.decision === "REJECT"
                  ? "Nêu rõ lý do từ chối (ví dụ: MSSV không khớp danh sách trường)..."
                  : "Ghi nhận căn cứ đối chiếu danh tính sinh viên..."
              }
              aria-invalid={userReasonError !== null}
              aria-describedby={userReasonError ? `${userReasonInputId}-error` : undefined}
              className="w-full rounded-md border border-border-control bg-surface p-3 text-text"
            />
            {userReasonError && (
              <p id={`${userReasonInputId}-error`} role="alert" className="text-sm text-danger">
                {userReasonError}
              </p>
            )}
          </div>
        </div>
      </Dialog>
    </div>
  );
}
