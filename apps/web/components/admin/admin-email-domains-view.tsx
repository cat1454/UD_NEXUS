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
  ACCOUNT_TYPE_LABELS,
  PROVIDER_LABELS,
  createEmailDomainFormSchema,
  updateEmailDomainFormSchema,
} from "@/lib/admin/schemas";
import { requestPortalJson, type ApiProblem, type PaginationMeta } from "@/lib/portal/api-client";

interface UniversityItem {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly isActive: boolean;
}

interface EmailDomainItem {
  readonly id: string;
  readonly domain: string;
  readonly universityId: string;
  readonly university: UniversityItem;
  readonly accountType: "STUDENT" | "STAFF";
  readonly provider: "GOOGLE" | "MICROSOFT";
  readonly tenantId: string | null;
  readonly isActive: boolean;
  readonly updatedById: string | null;
  readonly updatedAt: string;
}

interface PaginatedResponse<T> {
  readonly data: readonly T[];
  readonly meta: PaginationMeta;
}

type DomainAccountType = "STUDENT" | "STAFF";
type DomainProvider = "GOOGLE" | "MICROSOFT";

export function AdminEmailDomainsView() {
  const [universities, setUniversities] = useState<readonly UniversityItem[]>([]);
  const [domains, setDomains] = useState<readonly EmailDomainItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ApiProblem | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ApiProblem | null>(null);

  // Bộ lọc & phân trang
  const [universityFilter, setUniversityFilter] = useState("");
  const [accountTypeFilter, setAccountTypeFilter] = useState("");
  const [providerFilter, setProviderFilter] = useState("");
  const [activeFilter, setActiveFilter] = useState("");
  const [keyword, setKeyword] = useState("");
  const [domainPage, setDomainPage] = useState(1);
  const [domainsMeta, setDomainsMeta] = useState<PaginationMeta | null>(null);

  // Modal Thêm tên miền (API-121-POST)
  const [createOpen, setCreateOpen] = useState(false);
  const [createDomain, setCreateDomain] = useState("");
  const [createUniversityId, setCreateUniversityId] = useState("");
  const [createAccountType, setCreateAccountType] = useState<DomainAccountType>("STUDENT");
  const [createProvider, setCreateProvider] = useState<DomainProvider>("MICROSOFT");
  const [createTenantId, setCreateTenantId] = useState("");
  const [createFormError, setCreateFormError] = useState<string | null>(null);
  const [createApiError, setCreateApiError] = useState<ApiProblem | null>(null);
  const [creating, setCreating] = useState(false);

  // Modal Sửa tên miền (API-122)
  const [editing, setEditing] = useState<EmailDomainItem | null>(null);
  const [editAccountType, setEditAccountType] = useState<DomainAccountType>("STUDENT");
  const [editProvider, setEditProvider] = useState<DomainProvider>("MICROSOFT");
  const [editTenantId, setEditTenantId] = useState("");
  const [editActive, setEditActive] = useState(true);
  const [editFormError, setEditFormError] = useState<string | null>(null);
  const [editApiError, setEditApiError] = useState<ApiProblem | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const filterUniversityId = useId();
  const filterAccountTypeId = useId();
  const filterProviderId = useId();
  const filterActiveId = useId();
  const createUniversitySelectId = useId();
  const createAccountTypeSelectId = useId();
  const createProviderSelectId = useId();
  const editAccountTypeSelectId = useId();
  const editProviderSelectId = useId();
  const editActiveCheckboxId = useId();

  useEffect(() => {
    let active = true;
    void requestPortalJson<readonly UniversityItem[]>("/api/v1/universities").then((res) => {
      if (active && res.ok) {
        setUniversities(res.data);
        const firstUniversity = res.data[0];
        if (firstUniversity !== undefined) {
          setCreateUniversityId((prev) => prev || firstUniversity.id);
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const buildDomainsUrl = useCallback(
    (page: number) => {
      const params = new URLSearchParams({ page: String(page), size: "100" });
      if (universityFilter) params.set("universityId", universityFilter);
      if (accountTypeFilter) params.set("accountType", accountTypeFilter);
      if (providerFilter) params.set("provider", providerFilter);
      if (activeFilter) params.set("isActive", activeFilter);
      if (keyword.trim()) params.set("keyword", keyword.trim());
      return `/api/v1/admin/email-domains?${params.toString()}`;
    },
    [universityFilter, accountTypeFilter, providerFilter, activeFilter, keyword],
  );

  const loadDomains = useCallback(
    async (page = domainPage, allowFallback = true) => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await requestPortalJson<PaginatedResponse<EmailDomainItem>>(
          buildDomainsUrl(page),
        );
        if (!res.ok) {
          setLoadError(res.problem);
          return;
        }
        const items = res.data.data ?? [];
        const meta = res.data.meta;
        if (allowFallback && items.length === 0 && meta.total > 0 && page > meta.totalPages) {
          const lastPage = Math.max(1, meta.totalPages);
          setDomainPage(lastPage);
          await loadDomains(lastPage, false);
          return;
        }
        setDomains(items);
        setDomainsMeta(meta);
        setDomainPage(meta.page);
      } finally {
        setLoading(false);
      }
    },
    [buildDomainsUrl, domainPage],
  );

  useEffect(() => {
    let active = true;
    void requestPortalJson<PaginatedResponse<EmailDomainItem>>(buildDomainsUrl(domainPage)).then(
      (res) => {
        if (!active) return;
        if (res.ok) {
          setDomains(res.data.data ?? []);
          setDomainsMeta(res.data.meta);
          setLoadError(null);
        } else {
          setLoadError(res.problem);
        }
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [buildDomainsUrl, domainPage]);

  function openCreateModal() {
    setCreateDomain("");
    setCreateAccountType("STUDENT");
    setCreateProvider("MICROSOFT");
    setCreateTenantId("");
    setCreateFormError(null);
    setCreateApiError(null);
    setCreateOpen(true);
  }

  async function handleCreateDomain() {
    const parsed = createEmailDomainFormSchema.safeParse({
      domain: createDomain,
      universityId: createUniversityId,
      accountType: createAccountType,
      provider: createProvider,
      tenantId:
        createProvider === "MICROSOFT" && createTenantId.trim() !== ""
          ? createTenantId.trim()
          : undefined,
    });
    if (!parsed.success) {
      setCreateFormError(parsed.error.issues[0]?.message ?? "Dữ liệu tên miền chưa hợp lệ.");
      return;
    }

    setCreating(true);
    setCreateFormError(null);
    setCreateApiError(null);
    let res;
    try {
      res = await requestPortalJson<EmailDomainItem>("/api/v1/admin/email-domains", {
        method: "POST",
        body: parsed.data,
      });
    } finally {
      setCreating(false);
    }

    if (!res.ok) {
      setCreateApiError(res.problem);
      if (res.status === 0) {
        void loadDomains(domainPage);
      }
      return;
    }

    setFeedback(`Đã thêm tên miền ${res.data.domain} (${res.data.university.code}).`);
    setCreateOpen(false);
    await loadDomains(domainPage);
  }

  function openEditModal(item: EmailDomainItem) {
    setEditing(item);
    setEditAccountType(item.accountType);
    setEditProvider(item.provider);
    setEditTenantId(item.tenantId ?? "");
    setEditActive(item.isActive);
    setEditFormError(null);
    setEditApiError(null);
  }

  async function handleUpdateDomain() {
    if (editing === null) return;
    const parsed = updateEmailDomainFormSchema.safeParse({
      accountType: editAccountType,
      provider: editProvider,
      tenantId:
        editProvider === "MICROSOFT"
          ? editTenantId.trim() === ""
            ? null
            : editTenantId.trim()
          : undefined,
      isActive: editActive,
    });
    if (!parsed.success) {
      setEditFormError(parsed.error.issues[0]?.message ?? "Thông tin cập nhật chưa hợp lệ.");
      return;
    }

    setUpdatingId(editing.id);
    setEditFormError(null);
    setEditApiError(null);
    let res;
    try {
      res = await requestPortalJson<EmailDomainItem>(`/api/v1/admin/email-domains/${editing.id}`, {
        method: "PATCH",
        body: parsed.data,
      });
    } finally {
      setUpdatingId(null);
    }

    if (!res.ok) {
      setEditApiError(res.problem);
      if (res.status === 0) {
        void loadDomains(domainPage);
      }
      return;
    }

    setFeedback(`Đã cập nhật tên miền ${res.data.domain}.`);
    setEditing(null);
    await loadDomains(domainPage);
  }

  async function handleToggleActive(item: EmailDomainItem) {
    setActionError(null);
    setUpdatingId(item.id);
    let res;
    try {
      res = await requestPortalJson<EmailDomainItem>(`/api/v1/admin/email-domains/${item.id}`, {
        method: "PATCH",
        body: { isActive: !item.isActive },
      });
    } finally {
      setUpdatingId(null);
    }
    if (!res.ok) {
      setActionError(res.problem);
      if (res.status === 0) {
        void loadDomains(domainPage);
      }
      return;
    }
    setFeedback(
      res.data.isActive
        ? `Đã kích hoạt tên miền ${res.data.domain}.`
        : `Đã tạm tắt tên miền ${res.data.domain}.`,
    );
    await loadDomains(domainPage);
  }

  const columns: readonly DataTableColumn<EmailDomainItem>[] = [
    {
      key: "domain",
      header: "Tên miền",
      cell: (row) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-mono font-medium break-all text-text">{row.domain}</span>
          <span className="text-sm text-muted">
            {row.university.code} — {row.university.name}
          </span>
        </div>
      ),
    },
    {
      key: "accountType",
      header: "Loại tài khoản",
      cell: (row) => (
        <span className="text-sm">{ACCOUNT_TYPE_LABELS[row.accountType] ?? row.accountType}</span>
      ),
    },
    {
      key: "provider",
      header: "Nhà cung cấp",
      cell: (row) => (
        <div className="flex flex-col gap-0.5 text-sm">
          <span>{PROVIDER_LABELS[row.provider] ?? row.provider}</span>
          {row.tenantId && (
            <span className="font-mono text-xs text-muted">Tenant: {row.tenantId}</span>
          )}
        </div>
      ),
    },
    {
      key: "isActive",
      header: "Trạng thái",
      cell: (row) => <StatusBadge status={row.isActive ? "ACTIVE" : "INACTIVE"} />,
    },
    {
      key: "actions",
      header: "Thao tác",
      cell: (row) => (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={() => openEditModal(row)}>
            Chỉnh sửa
          </Button>
          <Button
            type="button"
            size="sm"
            variant={row.isActive ? "danger" : "primary"}
            loading={updatingId === row.id}
            onClick={() => void handleToggleActive(row)}
          >
            {updatingId === row.id ? "Đang lưu..." : row.isActive ? "Tạm tắt" : "Kích hoạt"}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-2xl font-semibold text-text">Tên miền thư điện tử</h1>
          <p className="text-muted">
            Quản lý tên miền email chính thức của các trường thành viên ĐHĐN, loại tài khoản và nhà
            cung cấp (Google Workspace / Microsoft 365).
          </p>
        </div>
        <Button type="button" variant="primary" onClick={openCreateModal}>
          Thêm tên miền
        </Button>
      </header>

      <Card title="Bộ lọc tên miền" headingLevel={2} className="p-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 lg:gap-4">
          <div className="col-span-2 flex flex-col gap-1.5 sm:col-span-1">
            <label htmlFor={filterUniversityId} className="text-sm font-medium text-text">
              Trường thành viên
            </label>
            <select
              id={filterUniversityId}
              value={universityFilter}
              onChange={(e) => {
                setUniversityFilter(e.target.value);
                setDomainPage(1);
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
          <div className="flex flex-col gap-1.5">
            <label htmlFor={filterAccountTypeId} className="text-sm font-medium text-text">
              Loại tài khoản
            </label>
            <select
              id={filterAccountTypeId}
              value={accountTypeFilter}
              onChange={(e) => {
                setAccountTypeFilter(e.target.value);
                setDomainPage(1);
              }}
              className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-text"
            >
              <option value="">Tất cả</option>
              <option value="STUDENT">{ACCOUNT_TYPE_LABELS.STUDENT}</option>
              <option value="STAFF">{ACCOUNT_TYPE_LABELS.STAFF}</option>
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={filterActiveId} className="text-sm font-medium text-text">
              Trạng thái
            </label>
            <select
              id={filterActiveId}
              value={activeFilter}
              onChange={(e) => {
                setActiveFilter(e.target.value);
                setDomainPage(1);
              }}
              className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-text"
            >
              <option value="">Tất cả</option>
              <option value="true">Đang kích hoạt</option>
              <option value="false">Đã tắt</option>
            </select>
          </div>
          <div className="col-span-2 flex flex-col gap-1.5 sm:col-span-1">
            <label htmlFor={filterProviderId} className="text-sm font-medium text-text">
              Nhà cung cấp
            </label>
            <select
              id={filterProviderId}
              value={providerFilter}
              onChange={(e) => {
                setProviderFilter(e.target.value);
                setDomainPage(1);
              }}
              className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-text"
            >
              <option value="">Tất cả</option>
              <option value="GOOGLE">{PROVIDER_LABELS.GOOGLE}</option>
              <option value="MICROSOFT">{PROVIDER_LABELS.MICROSOFT}</option>
            </select>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <TextField
              label="Tìm tên miền"
              value={keyword}
              onChange={(e) => {
                setKeyword(e.target.value);
                setDomainPage(1);
              }}
              placeholder="Ví dụ: dut.udn.vn"
            />
          </div>
        </div>
      </Card>

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-md border border-success/40 bg-success-subtle px-4 py-3 text-sm text-text"
        >
          {feedback}
        </div>
      )}

      {actionError && (
        <ErrorAlert
          title="Không thể cập nhật trạng thái tên miền"
          message={actionError.message}
          hint={actionError.hint}
          correlationId={actionError.correlationId}
        />
      )}

      {loadError ? (
        <ErrorAlert
          title="Không tải được danh sách tên miền"
          message={loadError.message}
          hint={loadError.hint}
          correlationId={loadError.correlationId}
          onRetry={() => void loadDomains()}
        />
      ) : loading ? (
        <LoadingSkeleton variant="table" count={5} />
      ) : domains.length === 0 ? (
        <EmptyState
          title="Chưa có tên miền phù hợp"
          description="Không tìm thấy tên miền nào khớp bộ lọc hiện tại."
        />
      ) : (
        <DataTable
          caption="Bảng tên miền thư điện tử ĐHĐN"
          columns={columns}
          rows={domains}
          rowKey={(row) => row.id}
        />
      )}
      {!loading && !loadError && domainsMeta !== null && (
        <PaginationControls
          meta={domainsMeta}
          ariaLabel="Phân trang tên miền thư điện tử"
          itemLabel="tên miền"
          loading={loading}
          onPageChange={(nextPage) => setDomainPage(nextPage)}
        />
      )}

      <Dialog
        open={createOpen}
        onClose={() => !creating && setCreateOpen(false)}
        closeDisabled={creating}
        title="Thêm tên miền thư điện tử"
        description="Gắn tên miền chính thức của trường thành viên ĐHĐN. Tên miền kích hoạt sẽ dùng cho OIDC và xác minh OTP."
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabledReason={creating ? "Đang lưu tên miền mới" : undefined}
              onClick={() => setCreateOpen(false)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={creating}
              onClick={() => void handleCreateDomain()}
            >
              {creating ? "Đang lưu..." : "Lưu tên miền"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {createApiError && (
            <ErrorAlert
              message={createApiError.message}
              hint={createApiError.hint}
              correlationId={createApiError.correlationId}
            />
          )}
          <TextField
            label="Tên miền"
            required
            value={createDomain}
            onChange={(e) => {
              setCreateDomain(e.target.value);
              if (createFormError) setCreateFormError(null);
            }}
            placeholder="sv1.dut.udn.vn"
            inputClassName="font-mono"
            hint="Không nhập phần user@. Chặn tên miền công cộng như gmail.com."
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor={createUniversitySelectId} className="text-sm font-medium text-text">
              Trường thành viên
            </label>
            <select
              id={createUniversitySelectId}
              value={createUniversityId}
              onChange={(e) => setCreateUniversityId(e.target.value)}
              className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-text"
            >
              {universities.map((uni) => (
                <option key={uni.id} value={uni.id}>
                  {uni.code} — {uni.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={createAccountTypeSelectId} className="text-sm font-medium text-text">
                Loại tài khoản
              </label>
              <select
                id={createAccountTypeSelectId}
                value={createAccountType}
                onChange={(e) => setCreateAccountType(e.target.value as DomainAccountType)}
                className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-text"
              >
                <option value="STUDENT">{ACCOUNT_TYPE_LABELS.STUDENT}</option>
                <option value="STAFF">{ACCOUNT_TYPE_LABELS.STAFF}</option>
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={createProviderSelectId} className="text-sm font-medium text-text">
                Nhà cung cấp
              </label>
              <select
                id={createProviderSelectId}
                value={createProvider}
                onChange={(e) => setCreateProvider(e.target.value as DomainProvider)}
                className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-text"
              >
                <option value="MICROSOFT">{PROVIDER_LABELS.MICROSOFT}</option>
                <option value="GOOGLE">{PROVIDER_LABELS.GOOGLE}</option>
              </select>
            </div>
          </div>
          {createProvider === "MICROSOFT" && (
            <TextField
              label="Mã Entra ID Tenant (tùy chọn)"
              value={createTenantId}
              onChange={(e) => setCreateTenantId(e.target.value)}
              placeholder="11111111-2222-3333-4444-555555555555"
              inputClassName="font-mono"
              hint="Dự phòng cho OIDC Microsoft 365 sau v1.0."
            />
          )}
          {createFormError && (
            <p role="alert" className="text-sm text-danger">
              {createFormError}
            </p>
          )}
        </div>
      </Dialog>

      <Dialog
        open={editing !== null}
        onClose={() => updatingId === null && setEditing(null)}
        closeDisabled={updatingId !== null}
        title={editing ? `Cập nhật tên miền ${editing.domain}` : ""}
        footer={
          editing && (
            <>
              <Button
                type="button"
                variant="secondary"
                disabledReason={updatingId !== null ? "Đang cập nhật tên miền" : undefined}
                onClick={() => setEditing(null)}
              >
                Hủy
              </Button>
              <Button
                type="button"
                variant="primary"
                loading={updatingId !== null}
                onClick={() => void handleUpdateDomain()}
              >
                {updatingId !== null ? "Đang cập nhật..." : "Cập nhật tên miền"}
              </Button>
            </>
          )
        }
      >
        <div className="flex flex-col gap-4">
          {editApiError && (
            <ErrorAlert
              message={editApiError.message}
              hint={editApiError.hint}
              correlationId={editApiError.correlationId}
            />
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={editAccountTypeSelectId} className="text-sm font-medium text-text">
                Loại tài khoản
              </label>
              <select
                id={editAccountTypeSelectId}
                value={editAccountType}
                onChange={(e) => setEditAccountType(e.target.value as DomainAccountType)}
                className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-text"
              >
                <option value="STUDENT">{ACCOUNT_TYPE_LABELS.STUDENT}</option>
                <option value="STAFF">{ACCOUNT_TYPE_LABELS.STAFF}</option>
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={editProviderSelectId} className="text-sm font-medium text-text">
                Nhà cung cấp
              </label>
              <select
                id={editProviderSelectId}
                value={editProvider}
                onChange={(e) => setEditProvider(e.target.value as DomainProvider)}
                className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-text"
              >
                <option value="MICROSOFT">{PROVIDER_LABELS.MICROSOFT}</option>
                <option value="GOOGLE">{PROVIDER_LABELS.GOOGLE}</option>
              </select>
            </div>
          </div>
          {editProvider === "MICROSOFT" && (
            <TextField
              label="Mã Entra ID Tenant (tùy chọn)"
              value={editTenantId}
              onChange={(e) => setEditTenantId(e.target.value)}
              placeholder="Để trống để xóa mã tenant"
              inputClassName="font-mono"
            />
          )}
          <label
            htmlFor={editActiveCheckboxId}
            className="flex items-center gap-2 text-sm text-text"
          >
            <input
              id={editActiveCheckboxId}
              type="checkbox"
              checked={editActive}
              onChange={(e) => setEditActive(e.target.checked)}
              className="size-4"
            />
            Kích hoạt tên miền này cho OIDC và gửi OTP xác minh
          </label>
          {editFormError && (
            <p role="alert" className="text-sm text-danger">
              {editFormError}
            </p>
          )}
        </div>
      </Dialog>
    </div>
  );
}
