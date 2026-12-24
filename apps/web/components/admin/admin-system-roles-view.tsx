"use client";
// Quyền hệ thống (/admin/roles, T-434): tìm tài khoản, đổi vai trò qua hộp thoại xác nhận có lý do bắt
// buộc. Mặc định chỉ hiện Quản trị viên để danh sách ngắn và không phơi email sinh viên khi chưa tìm.
import { useEffect, useId, useState } from "react";

import { PaginationControls } from "@/components/portal/pagination-controls";
import {
  Button,
  DataTable,
  Dialog,
  EmptyState,
  ErrorAlert,
  LoadingSkeleton,
  TextField,
  type DataTableColumn,
} from "@/components/ui";
import { SYSTEM_ROLE_REASON_MAX_LENGTH } from "@/lib/admin/schemas";
import { requestPortalJson, type ApiProblem, type PaginationMeta } from "@/lib/portal/api-client";
import {
  parseChoiceParam,
  choiceParam,
  pageParam,
  parsePageParam,
  replaceUrlParams,
} from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import { REASON_REQUIRED_HINT } from "./admin-units-model";
import { FeedbackNote } from "./feedback-note";
import { FilterChips } from "./filter-chips";
import { StaffRoleRequestsPanel } from "./staff-role-requests-panel";
import { useDebouncedValue } from "./use-debounced-value";

type Role = "ADMIN" | "STAFF" | "STUDENT";

interface Account {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly systemRole: Role;
  readonly accountStatus: string;
  readonly university: { readonly code: string; readonly name: string } | null;
}

interface ListState {
  readonly key: string;
  readonly items: readonly Account[];
  readonly meta: PaginationMeta | null;
  readonly error: ApiProblem | null;
}

const ROLES: readonly { value: Role; label: string; effect: string }[] = [
  {
    value: "ADMIN",
    label: "Quản trị viên Đại học Đà Nẵng",
    effect: "Duyệt đơn vị, kiểm duyệt nội dung, xem nhật ký và cấp quyền cho người khác.",
  },
  {
    value: "STAFF",
    label: "Cán bộ, giảng viên",
    effect: "Không vào được trang quản trị. Được hướng dẫn đề tài nghiên cứu.",
  },
  {
    value: "STUDENT",
    label: "Sinh viên",
    effect: "Không vào được trang quản trị. Được tạo đội và tham gia ghép đội.",
  },
];

function roleLabel(role: Role): string {
  return ROLES.find((item) => item.value === role)?.label ?? role;
}

const ROLE_VALUES = ROLES.map((item) => item.value);
const DEFAULT_ROLE: Role = "ADMIN";

export function AdminSystemRolesView({ currentUserId }: { readonly currentUserId: string }) {
  const param = useUrlParams();
  const role = parseChoiceParam<Role>(param("role"), ROLE_VALUES, DEFAULT_ROLE);
  const [keywordInput, setKeywordInput] = useState("");
  const keyword = useDebouncedValue(keywordInput.trim(), 300);
  // Từ khóa có thể là tên hoặc email người khác nên không ghi lên đường dẫn.
  const page = parsePageParam(param("page"));
  const [reload, setReload] = useState(0);
  const [list, setList] = useState<ListState | null>(null);
  const [editing, setEditing] = useState<Account | null>(null);
  const [nextRole, setNextRole] = useState<Role | "">("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<ApiProblem | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const reasonId = useId();
  const roleName = useId();

  const params = new URLSearchParams({ page: String(page), size: "20", systemRole: role });
  if (keyword !== "") params.set("keyword", keyword);
  const url = `/api/v1/admin/system-roles?${params.toString()}`;
  const key = `${url}#${reload}`;
  const loading = list?.key !== key;

  useEffect(() => {
    let active = true;
    void requestPortalJson<{ data: readonly Account[]; meta: PaginationMeta }>(url).then((res) => {
      if (!active) return;
      setList(
        res.ok
          ? { key, items: res.data.data, meta: res.data.meta, error: null }
          : { key, items: [], meta: null, error: res.problem },
      );
    });
    return () => {
      active = false;
    };
  }, [key, url]);

  function open(account: Account) {
    setEditing(account);
    setNextRole("");
    setReason("");
    setActionError(null);
    setFeedback(null);
  }

  async function submit() {
    if (editing === null || nextRole === "" || reason.trim() === "" || submitting) return;
    setSubmitting(true);
    setActionError(null);
    const res = await requestPortalJson<Account>(`/api/v1/admin/system-roles/${editing.id}`, {
      method: "PATCH",
      body: { systemRole: nextRole, reason: reason.trim() },
    }).finally(() => setSubmitting(false));
    if (!res.ok) {
      setActionError(res.problem);
      return;
    }
    setFeedback(`${editing.fullName} giờ là ${roleLabel(res.data.systemRole)}.`);
    setEditing(null);
    setReload((n) => n + 1);
  }

  const columns: readonly DataTableColumn<Account>[] = [
    {
      key: "account",
      header: "Tài khoản",
      cell: (row) => (
        <div className="flex min-w-0 flex-col">
          <span className="font-medium break-words text-text">{row.fullName}</span>
          <span className="text-sm break-all text-muted">{row.email}</span>
        </div>
      ),
    },
    {
      key: "university",
      header: "Trường",
      cell: (row) => <span className="text-sm">{row.university?.name ?? "Chưa khai báo"}</span>,
    },
    {
      key: "role",
      header: "Vai trò",
      cell: (row) => (
        <span>
          {roleLabel(row.systemRole)}
          {row.accountStatus === "SUSPENDED" && (
            <span className="block text-sm text-danger">Đang bị khóa</span>
          )}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Thao tác",
      cell: (row) =>
        row.id === currentUserId ? (
          <span className="text-sm text-muted">Tài khoản của bạn</span>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => open(row)}>
            Đổi vai trò<span className="sr-only"> {row.fullName}</span>
          </Button>
        ),
    },
  ];

  const blocked =
    nextRole === "" ? "Chọn vai trò mới" : reason.trim() === "" ? REASON_REQUIRED_HINT : undefined;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-text">Quyền hệ thống</h1>
        <p className="text-muted">
          Cấp hoặc thu hồi quyền Quản trị viên Đại học Đà Nẵng. Thay đổi có hiệu lực ngay và được
          ghi vào nhật ký.
        </p>
      </header>
      <StaffRoleRequestsPanel
        onDecided={(text) => {
          setFeedback(text);
          setReload((n) => n + 1);
        }}
      />
      <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 shadow-sm">
        <FilterChips
          legend="Vai trò"
          options={ROLES}
          value={role}
          onChange={(next) => replaceUrlParams({ role: choiceParam(next, DEFAULT_ROLE), page: "" })}
        />
        <TextField
          label="Tìm theo tên hoặc email"
          type="search"
          value={keywordInput}
          onChange={(event) => {
            setKeywordInput(event.target.value);
            replaceUrlParams({ page: "" });
          }}
        />
      </div>
      {feedback && <FeedbackNote onDismiss={() => setFeedback(null)}>{feedback}</FeedbackNote>}
      {list === null || loading ? (
        <LoadingSkeleton variant="table" count={4} label="Đang tải tài khoản" />
      ) : list.error ? (
        <ErrorAlert
          title="Không tải được danh sách tài khoản"
          message={list.error.message}
          hint={list.error.hint}
          correlationId={list.error.correlationId}
          onRetry={() => setReload((n) => n + 1)}
        />
      ) : list.items.length === 0 ? (
        <EmptyState
          headingLevel={2}
          title="Không tìm thấy tài khoản"
          description="Thử từ khóa khác hoặc chọn vai trò khác."
        />
      ) : (
        <>
          <DataTable
            caption="Tài khoản theo vai trò hệ thống"
            hideCaption
            columns={columns}
            rows={list.items}
            rowKey={(row) => row.id}
          />
          {list.meta && (
            <PaginationControls
              meta={list.meta}
              ariaLabel="Phân trang tài khoản"
              itemLabel="tài khoản"
              onPageChange={(next) => replaceUrlParams({ page: pageParam(next) })}
            />
          )}
        </>
      )}
      <Dialog
        open={editing !== null}
        onClose={() => {
          if (!submitting) setEditing(null);
        }}
        title={editing ? `Đổi vai trò của ${editing.fullName}?` : ""}
        description={
          editing ? `${editing.email} đang là ${roleLabel(editing.systemRole)}.` : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              disabledReason={submitting ? "Đang đổi vai trò" : undefined}
              onClick={() => setEditing(null)}
            >
              Hủy
            </Button>
            <Button
              variant={editing?.systemRole === "ADMIN" ? "danger" : "primary"}
              loading={submitting}
              disabledReason={submitting ? undefined : blocked}
              onClick={() => void submit()}
            >
              {editing?.systemRole === "ADMIN" ? "Thu hồi quyền Quản trị" : "Đổi vai trò"}
            </Button>
          </>
        }
      >
        {editing && (
          <div className="flex flex-col gap-4">
            {actionError && (
              <ErrorAlert
                message={actionError.message}
                hint={actionError.hint}
                correlationId={actionError.correlationId}
              />
            )}
            <fieldset className="flex flex-col gap-2" disabled={submitting}>
              <legend className="mb-1 font-medium text-text">Vai trò mới</legend>
              {ROLES.filter((item) => item.value !== editing.systemRole).map((item) => (
                <label key={item.value} className="flex min-h-touch items-start gap-3 py-2">
                  <input
                    type="radio"
                    name={roleName}
                    className="mt-1 size-5 shrink-0"
                    checked={nextRole === item.value}
                    onChange={() => setNextRole(item.value)}
                  />
                  <span>
                    <span className="block font-medium">{item.label}</span>
                    <span className="block text-sm text-muted">{item.effect}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="flex flex-col gap-1">
              <label htmlFor={reasonId} className="font-medium text-text">
                Lý do <span className="text-danger">*</span>
              </label>
              <textarea
                id={reasonId}
                rows={3}
                required
                maxLength={SYSTEM_ROLE_REASON_MAX_LENGTH}
                disabled={submitting}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                className="w-full rounded-md border border-border-control bg-surface p-3 text-base text-text"
              />
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
