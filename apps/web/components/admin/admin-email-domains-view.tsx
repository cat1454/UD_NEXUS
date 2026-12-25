"use client";
// Trang Tên miền email (/admin/email-domains, SC-37): bật/tắt chỉ bằng nút trên dòng, tắt phải xác nhận
// vì ảnh hưởng cả trường, và trang nói sẵn điều gì xảy ra khi tắt (như trang tên miền đã xác minh của
// các bộ quản trị email quen thuộc); bộ lọc gọn (ô tìm chờ ngừng gõ, trường, chip trạng thái có số
// đếm); đổi bộ lọc thì làm mờ bảng cũ trong lúc tải; nhãn thường thay cho chữ kỹ thuật.
import { useEffect, useId, useState, type ReactNode } from "react";

import { PaginationControls } from "@/components/portal/pagination-controls";
import {
  Button,
  ConfirmDialog,
  DataTable,
  Dialog,
  EmptyState,
  ActionError,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  StatusBadge,
  TextField,
  type DataTableColumn,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { formatUniversityOption, formatVnDateTime } from "@/components/organizer/unit-labels";
import { createEmailDomainFormSchema, updateEmailDomainFormSchema } from "@/lib/admin/schemas";
import { requestPortalJson, type ApiProblem, type PaginationMeta } from "@/lib/portal/api-client";
import {
  pageParam,
  parseChoiceParam,
  parseIdParam,
  parsePageParam,
  replaceUrlParams,
} from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import {
  DOMAIN_ACTIVE_FILTERS,
  ACCOUNT_TYPE_TEXT,
  INACTIVE_DOMAIN_NOTE,
  PROVIDER_TEXT,
  accountTypeText,
  buildDomainsUrl,
  disableDomainConsequence,
  domainCountUrl,
  domainsEmptyCopy,
  hasActiveDomainFilter,
  providerText,
  staffDomainConsequence,
  withDomainCounts,
  type DomainAccountType,
  type DomainProvider,
} from "./admin-email-domains-model";
import { FeedbackNote } from "./feedback-note";
import { FilterChips } from "./filter-chips";
import { useDebouncedValue } from "./use-debounced-value";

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
  readonly accountType: DomainAccountType;
  readonly provider: DomainProvider;
  readonly tenantId: string | null;
  readonly isActive: boolean;
  readonly updatedById: string | null;
  readonly updatedAt: string;
}

interface PaginatedResponse<T> {
  readonly data: readonly T[];
  readonly meta: PaginationMeta;
}

interface ListState {
  readonly key: string;
  readonly items: readonly EmailDomainItem[];
  readonly meta: PaginationMeta | null;
  readonly error: ApiProblem | null;
  /** Đã từng tải thành công: chưa thì hiện khung xương thay vì câu trống khi đang thử lại. */
  readonly loaded: boolean;
}

const ACTIVE_VALUES = DOMAIN_ACTIVE_FILTERS.map((option) => option.value);
const ACCOUNT_TYPE_VALUES: readonly ("" | DomainAccountType)[] = ["", "STUDENT", "STAFF"];
const PROVIDER_VALUES: readonly ("" | DomainProvider)[] = ["", "MICROSOFT", "GOOGLE"];

const SELECT_CLASS =
  "min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-base text-text transition-colors duration-(--duration-fast) hover:border-primary";

function SelectField({
  id,
  label,
  value,
  onChange,
  children,
  className,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={id} className="font-medium text-text">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={SELECT_CLASS}
      >
        {children}
      </select>
    </div>
  );
}

function TenantNote({ tenantId }: { readonly tenantId: string }) {
  return (
    <span className="text-sm text-muted">
      Mã tổ chức Microsoft: <span className="font-mono break-all">{tenantId}</span>
    </span>
  );
}

export function AdminEmailDomainsView() {
  const [universities, setUniversities] = useState<readonly UniversityItem[]>([]);
  const [universitiesError, setUniversitiesError] = useState<ApiProblem | null>(null);
  const [universitiesReload, setUniversitiesReload] = useState(0);
  const [universitiesLoaded, setUniversitiesLoaded] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [poppedId, setPoppedId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ApiProblem | null>(null);

  // Bộ lọc & phân trang
  const param = useUrlParams();
  const [keywordInput, setKeywordInput] = useState(param("q"));
  const debouncedKeyword = useDebouncedValue(keywordInput.trim(), 300);
  const keyword = param("q");
  // Bộ lọc bị xóa từ bên ngoài (bấm lại mục trên menu) thì ô tìm cũng trống theo.
  const [appliedKeyword, setAppliedKeyword] = useState(keyword);
  if (appliedKeyword !== keyword) {
    setAppliedKeyword(keyword);
    if (keyword === "") setKeywordInput("");
  }
  const universityFilter = parseIdParam(param("university"));
  const activeFilter = parseChoiceParam(param("active"), ACTIVE_VALUES, "");
  const accountTypeFilter = parseChoiceParam(param("type"), ACCOUNT_TYPE_VALUES, "");
  const providerFilter = parseChoiceParam(param("provider"), PROVIDER_VALUES, "");
  const domainPage = parsePageParam(param("page"));
  // Từ khóa đã chốt mới lên đường dẫn, cùng lúc về trang 1, nên không gửi yêu cầu thừa.
  useEffect(() => {
    const applied = new URLSearchParams(window.location.search).get("q") ?? "";
    if (debouncedKeyword !== applied) replaceUrlParams({ q: debouncedKeyword, page: "" });
  }, [debouncedKeyword]);
  const [reloadToken, setReloadToken] = useState(0);
  const [listState, setListState] = useState<ListState | null>(null);
  const [domainCounts, setDomainCounts] = useState<{
    active: number | null;
    inactive: number | null;
  }>({ active: null, inactive: null });
  const [countsToken, setCountsToken] = useState(0);

  // Hộp thoại Thêm tên miền (API-121-POST)
  const [createOpen, setCreateOpen] = useState(false);
  const [createDomain, setCreateDomain] = useState("");
  const [createUniversityId, setCreateUniversityId] = useState("");
  const [createAccountType, setCreateAccountType] = useState<DomainAccountType>("STUDENT");
  const [createProvider, setCreateProvider] = useState<DomainProvider>("MICROSOFT");
  const [createTenantId, setCreateTenantId] = useState("");
  const [createFormError, setCreateFormError] = useState<string | null>(null);
  const [createApiError, setCreateApiError] = useState<ApiProblem | null>(null);
  const [creating, setCreating] = useState(false);

  // Hộp thoại Sửa tên miền (API-122): chỉ sửa thông tin, bật/tắt nằm trên dòng.
  const [editing, setEditing] = useState<EmailDomainItem | null>(null);
  const [editAccountType, setEditAccountType] = useState<DomainAccountType>("STUDENT");
  const [editProvider, setEditProvider] = useState<DomainProvider>("MICROSOFT");
  const [editTenantId, setEditTenantId] = useState("");
  const [editFormError, setEditFormError] = useState<string | null>(null);
  const [editApiError, setEditApiError] = useState<ApiProblem | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Hỏi lại trước khi lưu một tên miền tự cấp vai trò giảng viên (ADR-57).
  const [isConfirmingStaff, setIsConfirmingStaff] = useState(false);

  // Bật/tắt trên dòng
  const [disableTarget, setDisableTarget] = useState<EmailDomainItem | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const filterUniversityId = useId();
  const filterAccountTypeId = useId();
  const filterProviderId = useId();
  const createUniversitySelectId = useId();
  const createAccountTypeSelectId = useId();
  const createProviderSelectId = useId();
  const editAccountTypeSelectId = useId();
  const editProviderSelectId = useId();

  useEffect(() => {
    let active = true;
    void requestPortalJson<readonly UniversityItem[]>("/api/v1/universities").then((res) => {
      if (!active) return;
      setUniversitiesLoaded(true);
      if (!res.ok) {
        setUniversitiesError(res.problem);
        return;
      }
      setUniversitiesError(null);
      setUniversities(res.data);
      const firstUniversity = res.data[0];
      if (firstUniversity !== undefined) {
        setCreateUniversityId((prev) => prev || firstUniversity.id);
      }
    });
    return () => {
      active = false;
    };
  }, [universitiesReload]);

  // Số tên miền đang bật / đã tắt trên chip; tải lại sau khi thêm, bật hoặc tắt.
  useEffect(() => {
    let active = true;
    void Promise.all([
      requestPortalJson<PaginatedResponse<EmailDomainItem>>(domainCountUrl("true")),
      requestPortalJson<PaginatedResponse<EmailDomainItem>>(domainCountUrl("false")),
    ]).then(([activeRes, inactiveRes]) => {
      if (!active) return;
      setDomainCounts({
        active: activeRes.ok ? activeRes.data.meta.total : null,
        inactive: inactiveRes.ok ? inactiveRes.data.meta.total : null,
      });
    });
    return () => {
      active = false;
    };
  }, [countsToken]);

  const filters = {
    keyword,
    universityId: universityFilter,
    isActive: activeFilter,
    accountType: accountTypeFilter,
    provider: providerFilter,
  };
  const domainsUrl = buildDomainsUrl({ ...filters, page: domainPage });
  const domainsKey = `${domainsUrl}#${reloadToken}`;
  const loading = listState?.key !== domainsKey;

  useEffect(() => {
    let active = true;
    void requestPortalJson<PaginatedResponse<EmailDomainItem>>(domainsUrl).then((res) => {
      if (!active) return;
      if (!res.ok) {
        setListState((prev) => ({
          key: domainsKey,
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
        replaceUrlParams({ page: pageParam(meta.totalPages) });
        return;
      }
      setListState({ key: domainsKey, items, meta, error: null, loaded: true });
    });
    return () => {
      active = false;
    };
  }, [domainsKey, domainsUrl]);

  const staffDomain = editing?.domain ?? createDomain.trim().toLowerCase();

  function clearRowFeedback() {
    setFeedback(null);
    setPoppedId(null);
    setActionError(null);
  }

  function replaceRow(updated: EmailDomainItem) {
    setListState((prev) =>
      prev === null
        ? prev
        : {
            ...prev,
            items: prev.items.map((row) => (row.id === updated.id ? updated : row)),
          },
    );
  }

  function openCreateModal() {
    setCreateDomain("");
    setCreateAccountType("STUDENT");
    setCreateProvider("MICROSOFT");
    setCreateTenantId("");
    setCreateFormError(null);
    setCreateApiError(null);
    setCreateOpen(true);
    clearRowFeedback();
  }

  async function handleCreateDomain(isStaffConfirmed = false) {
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
      setCreateFormError(parsed.error.issues[0]?.message ?? "Thông tin tên miền chưa hợp lệ.");
      return;
    }
    if (parsed.data.accountType === "STAFF" && !isStaffConfirmed) {
      setIsConfirmingStaff(true);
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
      if (res.status === 0) setReloadToken((n) => n + 1);
      return;
    }

    setFeedback(`Đã thêm tên miền ${res.data.domain} cho ${res.data.university.name}.`);
    setPoppedId(res.data.id);
    setCreateOpen(false);
    setReloadToken((n) => n + 1);
    setCountsToken((n) => n + 1);
  }

  function openEditModal(item: EmailDomainItem) {
    setEditing(item);
    setEditAccountType(item.accountType);
    setEditProvider(item.provider);
    setEditTenantId(item.tenantId ?? "");
    setEditFormError(null);
    setEditApiError(null);
    clearRowFeedback();
  }

  async function handleUpdateDomain(isStaffConfirmed = false) {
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
      // Hộp sửa không đổi trạng thái bật/tắt; chỉ dùng để qua kiểm tra rồi bỏ khỏi yêu cầu.
      isActive: editing.isActive,
    });
    if (!parsed.success) {
      setEditFormError(parsed.error.issues[0]?.message ?? "Thông tin cập nhật chưa hợp lệ.");
      return;
    }
    const becomesStaff = editing.accountType !== "STAFF" && editAccountType === "STAFF";
    if (becomesStaff && !isStaffConfirmed) {
      setIsConfirmingStaff(true);
      return;
    }
    const { isActive: _unchanged, ...body } = parsed.data;
    void _unchanged;

    setSavingEdit(true);
    setEditFormError(null);
    setEditApiError(null);
    let res;
    try {
      res = await requestPortalJson<EmailDomainItem>(`/api/v1/admin/email-domains/${editing.id}`, {
        method: "PATCH",
        body,
      });
    } finally {
      setSavingEdit(false);
    }

    if (!res.ok) {
      setEditApiError(res.problem);
      if (res.status === 0) setReloadToken((n) => n + 1);
      return;
    }

    replaceRow(res.data);
    setFeedback(`Đã lưu thay đổi cho ${res.data.domain}.`);
    setPoppedId(res.data.id);
    setEditing(null);
  }

  async function setDomainActive(item: EmailDomainItem, nextActive: boolean) {
    clearRowFeedback();
    setTogglingId(item.id);
    let res;
    try {
      res = await requestPortalJson<EmailDomainItem>(`/api/v1/admin/email-domains/${item.id}`, {
        method: "PATCH",
        body: { isActive: nextActive },
      });
    } finally {
      setTogglingId(null);
    }
    setDisableTarget(null);
    if (!res.ok) {
      setActionError(res.problem);
      if (res.status === 0) setReloadToken((n) => n + 1);
      return;
    }
    replaceRow(res.data);
    setPoppedId(res.data.id);
    setCountsToken((n) => n + 1);
    setFeedback(
      res.data.isActive
        ? `Đã bật ${res.data.domain}. Email thuộc tên miền này lại được tự xác thực.`
        : `Đã tắt ${res.data.domain}. Bật lại bất cứ lúc nào bằng nút Bật trên dòng.`,
    );
  }

  const columns: readonly DataTableColumn<EmailDomainItem>[] = [
    {
      key: "domain",
      header: "Tên miền",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-mono font-medium break-all text-text">{row.domain}</span>
          <span className="text-sm text-muted">{row.university.name}</span>
        </div>
      ),
    },
    {
      key: "accountType",
      header: "Dùng cho",
      cell: (row) => <span className="text-sm">{accountTypeText(row.accountType)}</span>,
    },
    {
      key: "provider",
      header: "Đăng nhập bằng",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-1 text-sm">
          <span>{providerText(row.provider)}</span>
          {row.tenantId && <TenantNote tenantId={row.tenantId} />}
        </div>
      ),
    },
    {
      key: "isActive",
      header: "Trạng thái",
      cell: (row) => (
        <div className="flex flex-col gap-1">
          <span
            key={row.id === poppedId ? `${String(row.isActive)}-pop` : "badge"}
            className={cx("inline-flex w-fit", row.id === poppedId && "ui-pop")}
          >
            <StatusBadge
              status={row.isActive ? "ACTIVE" : "INACTIVE"}
              label={row.isActive ? "Đang bật" : "Đã tắt"}
            />
          </span>
          {!row.isActive && <span className="text-sm text-muted">{INACTIVE_DOMAIN_NOTE}</span>}
        </div>
      ),
    },
    {
      key: "actions",
      header: "Thao tác",
      cell: (row) => {
        const busy = togglingId === row.id;
        return (
          <div className="flex flex-nowrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => openEditModal(row)}>
              Sửa<span className="sr-only"> {row.domain}</span>
            </Button>
            {row.isActive ? (
              <Button
                size="sm"
                variant="danger-outline"
                disabledReason={togglingId !== null && !busy ? "Đang lưu dòng khác" : undefined}
                onClick={() => {
                  clearRowFeedback();
                  setDisableTarget(row);
                }}
              >
                Tắt<span className="sr-only"> {row.domain}</span>
              </Button>
            ) : (
              <Button
                size="sm"
                variant="primary"
                loading={busy}
                disabledReason={togglingId !== null && !busy ? "Đang lưu dòng khác" : undefined}
                onClick={() => void setDomainActive(row, true)}
              >
                {busy ? "Đang bật…" : "Bật"}
                <span className="sr-only"> {row.domain}</span>
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const emptyCopy = domainsEmptyCopy(filters);
  const filtered = hasActiveDomainFilter(filters) || keywordInput.trim() !== "";
  const universityOptions = universities.map((uni) => (
    <option key={uni.id} value={uni.id}>
      {formatUniversityOption(uni)}
    </option>
  ));

  function resetFilters() {
    setKeywordInput("");
    replaceUrlParams({ q: "", university: "", active: "", type: "", provider: "", page: "" });
  }

  const refreshing = listState?.loaded === true && loading;

  return (
    <div className="flex flex-col gap-6">
      <header className="ui-enter flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold text-text">Tên miền email</h1>
          <p className="text-muted">
            Email thuộc các tên miền đang bật được tự xác thực là sinh viên hoặc cán bộ của trường.
          </p>
        </div>
        <Button variant="primary" onClick={openCreateModal} className="shrink-0">
          Thêm tên miền
        </Button>
      </header>

      <p className="ui-enter flex items-start gap-2 rounded-md bg-info-subtle px-4 py-3 text-sm text-text">
        <Icon name="info" className="mt-1 shrink-0 text-info" />
        <span>
          Tắt tên miền thì email mới không còn tự xác thực. Tài khoản cũ không đổi, không ai bị đăng
          xuất. Bật lại được bất cứ lúc nào.
        </span>
      </p>

      <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <TextField
            className="md:col-span-2"
            label="Tìm tên miền"
            type="search"
            value={keywordInput}
            onChange={(event) => setKeywordInput(event.target.value)}
            placeholder="Ví dụ: dut.udn.vn"
          />
          <SelectField
            id={filterUniversityId}
            label="Trường"
            value={universityFilter}
            onChange={(value) => {
              replaceUrlParams({ university: value, page: "" });
            }}
          >
            <option value="">Tất cả trường</option>
            {universityOptions}
          </SelectField>
        </div>
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <FilterChips
            legend="Trạng thái"
            options={withDomainCounts(domainCounts)}
            value={activeFilter}
            onChange={(value) => {
              replaceUrlParams({ active: value, page: "" });
            }}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:w-112 md:shrink-0">
            <SelectField
              id={filterAccountTypeId}
              label="Dùng cho"
              value={accountTypeFilter}
              onChange={(value) => {
                replaceUrlParams({ type: value, page: "" });
              }}
            >
              <option value="">Tất cả</option>
              <option value="STUDENT">{ACCOUNT_TYPE_TEXT.STUDENT}</option>
              <option value="STAFF">{ACCOUNT_TYPE_TEXT.STAFF}</option>
            </SelectField>
            <SelectField
              id={filterProviderId}
              label="Đăng nhập bằng"
              value={providerFilter}
              onChange={(value) => {
                replaceUrlParams({ provider: value, page: "" });
              }}
            >
              <option value="">Tất cả</option>
              <option value="MICROSOFT">{PROVIDER_TEXT.MICROSOFT}</option>
              <option value="GOOGLE">{PROVIDER_TEXT.GOOGLE}</option>
            </SelectField>
          </div>
        </div>
      </div>

      {feedback && <FeedbackNote onDismiss={() => setFeedback(null)}>{feedback}</FeedbackNote>}

      <ActionError error={actionError} title="Chưa đổi được trạng thái tên miền" />

      {listState?.error && !loading ? (
        <ErrorAlert
          title="Không tải được danh sách tên miền"
          message={listState.error.message}
          hint={listState.error.hint}
          correlationId={listState.error.correlationId}
          onRetry={() => setReloadToken((n) => n + 1)}
        />
      ) : listState === null || !listState.loaded ? (
        <LoadingSkeleton variant="table" count={5} label="Đang tải tên miền" />
      ) : (
        <div className="flex flex-col gap-3" aria-busy={refreshing || undefined}>
          {refreshing && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted">
              <Icon name="spinner" />
              Đang cập nhật danh sách…
            </p>
          )}
          <div
            className={cx(
              "transition-opacity duration-(--duration-fast)",
              refreshing && "pointer-events-none opacity-55",
            )}
          >
            {listState.items.length === 0 ? (
              <EmptyState
                headingLevel={2}
                className="ui-enter"
                title={emptyCopy.title}
                description={emptyCopy.description}
                action={
                  filtered ? (
                    <Button variant="secondary" onClick={resetFilters}>
                      Bỏ bộ lọc
                    </Button>
                  ) : (
                    <Button onClick={openCreateModal}>Thêm tên miền</Button>
                  )
                }
              />
            ) : (
              <div className="ui-enter">
                <DataTable
                  caption="Tên miền email các trường"
                  hideCaption
                  columns={columns}
                  rows={listState.items}
                  rowKey={(row) => row.id}
                />
              </div>
            )}
          </div>
        </div>
      )}
      {!listState?.error && listState?.meta && (
        <PaginationControls
          meta={listState.meta}
          ariaLabel="Phân trang tên miền email"
          itemLabel="tên miền"
          loading={loading}
          onPageChange={(nextPage) => replaceUrlParams({ page: pageParam(nextPage) })}
        />
      )}

      <ConfirmDialog
        open={disableTarget !== null}
        onClose={() => {
          if (togglingId === null) setDisableTarget(null);
        }}
        onConfirm={() => {
          if (disableTarget !== null) void setDomainActive(disableTarget, false);
        }}
        title={disableTarget ? `Tắt tên miền ${disableTarget.domain}?` : ""}
        description={disableTarget ? disableDomainConsequence(disableTarget) : ""}
        confirmLabel={togglingId !== null ? "Đang tắt…" : "Tắt tên miền"}
        confirmVariant="danger"
        icon="alert"
        loading={togglingId !== null}
      />

      <ConfirmDialog
        open={isConfirmingStaff}
        onClose={() => setIsConfirmingStaff(false)}
        onConfirm={() => {
          setIsConfirmingStaff(false);
          void (editing === null ? handleCreateDomain(true) : handleUpdateDomain(true));
        }}
        title={`Dùng ${staffDomain} cho Cán bộ, giảng viên?`}
        description={staffDomainConsequence(staffDomain)}
        confirmLabel="Dùng cho giảng viên"
        icon="alert"
      />

      <Dialog
        open={createOpen && !isConfirmingStaff}
        onClose={() => {
          if (!creating) setCreateOpen(false);
        }}
        closeDisabled={creating}
        title="Thêm tên miền email"
        description="Email thuộc tên miền này sẽ được tự xác thực là của trường khi người dùng đăng nhập hoặc nhận mã xác nhận gửi tới email trường."
        footer={
          <>
            <Button
              variant="secondary"
              disabledReason={creating ? "Đang lưu tên miền" : undefined}
              onClick={() => setCreateOpen(false)}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              loading={creating}
              disabledReason={
                creating
                  ? undefined
                  : universities.length === 0
                    ? "Cần danh sách trường"
                    : createDomain.trim() === ""
                      ? "Nhập tên miền để lưu"
                      : undefined
              }
              onClick={() => void handleCreateDomain()}
            >
              {creating ? "Đang lưu…" : "Lưu tên miền"}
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
            onChange={(event) => {
              setCreateDomain(event.target.value);
              if (createFormError) setCreateFormError(null);
            }}
            placeholder="sv1.dut.udn.vn"
            inputClassName="font-mono"
            autoCapitalize="none"
            spellCheck={false}
            hint="Chỉ phần sau @. Không nhận tên miền công cộng như gmail.com."
          />
          {universitiesError ? (
            <ErrorAlert
              title="Không tải được danh sách trường"
              message={universitiesError.message}
              hint="Cần danh sách trường để gắn tên miền. Thử tải lại."
              correlationId={universitiesError.correlationId}
              onRetry={() => {
                setUniversitiesError(null);
                setUniversitiesLoaded(false);
                setUniversitiesReload((n) => n + 1);
              }}
            />
          ) : !universitiesLoaded ? (
            <LoadingSkeleton variant="lines" count={1} label="Đang tải danh sách trường" />
          ) : (
            <SelectField
              id={createUniversitySelectId}
              label="Trường"
              value={createUniversityId}
              onChange={setCreateUniversityId}
            >
              {universityOptions}
            </SelectField>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              id={createAccountTypeSelectId}
              label="Dùng cho"
              value={createAccountType}
              onChange={(value) => setCreateAccountType(value as DomainAccountType)}
            >
              <option value="STUDENT">{ACCOUNT_TYPE_TEXT.STUDENT}</option>
              <option value="STAFF">{ACCOUNT_TYPE_TEXT.STAFF}</option>
            </SelectField>
            <SelectField
              id={createProviderSelectId}
              label="Đăng nhập bằng"
              value={createProvider}
              onChange={(value) => setCreateProvider(value as DomainProvider)}
            >
              <option value="MICROSOFT">{PROVIDER_TEXT.MICROSOFT}</option>
              <option value="GOOGLE">{PROVIDER_TEXT.GOOGLE}</option>
            </SelectField>
          </div>
          {createProvider === "MICROSOFT" && (
            <TextField
              label="Mã tổ chức Microsoft (không bắt buộc)"
              value={createTenantId}
              onChange={(event) => setCreateTenantId(event.target.value)}
              placeholder="11111111-2222-3333-4444-555555555555"
              inputClassName="font-mono"
              autoCapitalize="none"
              spellCheck={false}
              hint="Có thể để trống. Lấy ở trang quản trị Microsoft 365 của trường."
            />
          )}
          {createFormError && (
            <p role="alert" className="flex items-start gap-1 text-sm text-danger">
              <Icon name="alert" className="mt-1" />
              <span>{createFormError}</span>
            </p>
          )}
        </div>
      </Dialog>

      <Dialog
        open={editing !== null && !isConfirmingStaff}
        onClose={() => {
          if (!savingEdit) setEditing(null);
        }}
        closeDisabled={savingEdit}
        title={editing ? `Sửa tên miền ${editing.domain}` : ""}
        footer={
          editing && (
            <>
              <Button
                variant="secondary"
                disabledReason={savingEdit ? "Đang lưu thay đổi" : undefined}
                onClick={() => setEditing(null)}
              >
                Hủy
              </Button>
              <Button
                variant="primary"
                loading={savingEdit}
                onClick={() => void handleUpdateDomain()}
              >
                {savingEdit ? "Đang lưu…" : "Lưu thay đổi"}
              </Button>
            </>
          )
        }
      >
        {editing && (
          <div className="flex flex-col gap-4">
            {editApiError && (
              <ErrorAlert
                message={editApiError.message}
                hint={editApiError.hint}
                correlationId={editApiError.correlationId}
              />
            )}
            <p className="flex flex-wrap items-center gap-2 rounded-md bg-surface-sunken p-3 text-sm text-muted">
              <StatusBadge
                status={editing.isActive ? "ACTIVE" : "INACTIVE"}
                label={editing.isActive ? "Đang bật" : "Đã tắt"}
              />
              <span>
                {editing.university.name} · sửa lần cuối {formatVnDateTime(editing.updatedAt)}. Bật
                hoặc tắt bằng nút trên dòng.
              </span>
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SelectField
                id={editAccountTypeSelectId}
                label="Dùng cho"
                value={editAccountType}
                onChange={(value) => setEditAccountType(value as DomainAccountType)}
              >
                <option value="STUDENT">{ACCOUNT_TYPE_TEXT.STUDENT}</option>
                <option value="STAFF">{ACCOUNT_TYPE_TEXT.STAFF}</option>
              </SelectField>
              <SelectField
                id={editProviderSelectId}
                label="Đăng nhập bằng"
                value={editProvider}
                onChange={(value) => setEditProvider(value as DomainProvider)}
              >
                <option value="MICROSOFT">{PROVIDER_TEXT.MICROSOFT}</option>
                <option value="GOOGLE">{PROVIDER_TEXT.GOOGLE}</option>
              </SelectField>
            </div>
            {editProvider === "MICROSOFT" ? (
              <TextField
                label="Mã tổ chức Microsoft (không bắt buộc)"
                value={editTenantId}
                onChange={(event) => setEditTenantId(event.target.value)}
                placeholder="Để trống nếu không dùng"
                inputClassName="font-mono"
                autoCapitalize="none"
                spellCheck={false}
              />
            ) : editing.tenantId ? (
              <p className="text-sm text-muted">
                Chuyển sang Google Workspace sẽ xóa mã tổ chức Microsoft đã lưu.
              </p>
            ) : null}
            {editFormError && (
              <p role="alert" className="flex items-start gap-1 text-sm text-danger">
                <Icon name="alert" className="mt-1" />
                <span>{editFormError}</span>
              </p>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}
