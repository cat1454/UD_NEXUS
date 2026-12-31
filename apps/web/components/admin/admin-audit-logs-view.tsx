"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";

import { PaginationControls } from "@/components/portal/pagination-controls";
import {
  Button,
  Card,
  DataTable,
  Dialog,
  EmptyState,
  ErrorAlert,
  LoadingSkeleton,
  TextField,
  type DataTableColumn,
} from "@/components/ui";
import { requestPortalJson, type ApiProblem, type PaginationMeta } from "@/lib/portal/api-client";
import { pageParam, parsePageParam, replaceUrlParams } from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import {
  AUDIT_ACTION_OPTIONS,
  auditActionName,
  describeAuditFilters,
  vnDateTimeToIso,
} from "./audit-actions";
import { AuditIntegrityPanel } from "./audit-integrity-panel";

interface AuditLogItem {
  readonly id: string;
  readonly actorId: string | null;
  readonly actorRole: string | null;
  readonly action: string;
  readonly targetType: string | null;
  readonly targetId: string | null;
  readonly reason: string | null;
  readonly beforeData: unknown;
  readonly afterData: unknown;
  readonly createdAt: string;
  readonly prevHash: string;
  readonly rowHash: string;
}

interface AuditLogResponse {
  readonly data: readonly AuditLogItem[];
  readonly meta: PaginationMeta;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
}

function formatJson(value: unknown): string {
  return value === null || value === undefined
    ? "Không có dữ liệu"
    : JSON.stringify(value, null, 2);
}

/** Giá trị ô ngày giờ (`datetime-local`) từ đường dẫn; sai định dạng thì bỏ. */
function parseDateTimeParam(value: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? value : "";
}

export function AdminAuditLogsView() {
  const param = useUrlParams();
  const appliedActor = param("actor");
  const appliedAction = param("action");
  const appliedFrom = parseDateTimeParam(param("from"));
  const appliedTo = parseDateTimeParam(param("to"));
  const page = parsePageParam(param("page"));
  const appliedFilters = useMemo(
    () => ({ actorId: appliedActor, action: appliedAction, from: appliedFrom, to: appliedTo }),
    [appliedActor, appliedAction, appliedFrom, appliedTo],
  );
  const [actorId, setActorId] = useState(appliedActor);
  const [action, setAction] = useState(appliedAction);
  const [from, setFrom] = useState(appliedFrom);
  const [to, setTo] = useState(appliedTo);
  // Bộ lọc trên đường dẫn đổi (bấm lại mục trên menu) thì các ô nhập đổi theo.
  const [shownFilters, setShownFilters] = useState(appliedFilters);
  if (shownFilters !== appliedFilters) {
    setShownFilters(appliedFilters);
    setActorId(appliedActor);
    setAction(appliedAction);
    setFrom(appliedFrom);
    setTo(appliedTo);
  }
  const [rows, setRows] = useState<readonly AuditLogItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const loadRequestSeq = useRef(0);
  const [loadError, setLoadError] = useState<ApiProblem | null>(null);
  const [selected, setSelected] = useState<AuditLogItem | null>(null);
  const actorIdField = useId();
  const actionField = useId();
  const actionListId = useId();
  const fromField = useId();
  const toField = useId();

  const load = useCallback(async (nextPage: number, filters: typeof appliedFilters) => {
    const requestSeq = ++loadRequestSeq.current;
    setLoading(true);
    setLoadError(null);
    const params = new URLSearchParams({ page: String(nextPage), size: "20" });
    if (filters.actorId) params.set("actorId", filters.actorId);
    if (filters.action) params.set("action", filters.action);
    const fromIso = vnDateTimeToIso(filters.from);
    const toIsoValue = vnDateTimeToIso(filters.to);
    if (fromIso) params.set("from", fromIso);
    if (toIsoValue) params.set("to", toIsoValue);

    try {
      const response = await requestPortalJson<AuditLogResponse>(
        `/api/v1/admin/audit-logs?${params.toString()}`,
      );
      if (requestSeq !== loadRequestSeq.current) return;
      if (!response.ok) {
        setLoadError(response.problem);
        return;
      }
      setRows(response.data.data);
      setMeta(response.data.meta);
    } finally {
      if (requestSeq === loadRequestSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const scheduledSeq = loadRequestSeq.current;
    const timer = window.setTimeout(() => {
      if (loadRequestSeq.current === scheduledSeq) {
        void load(page, appliedFilters);
      }
    }, 0);
    return () => {
      window.clearTimeout(timer);
      loadRequestSeq.current += 1;
    };
  }, [load, page, appliedFilters]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = { actorId: actorId.trim(), action: action.trim(), from, to };
    const isSame =
      page === 1 &&
      next.actorId === appliedActor &&
      next.action === appliedAction &&
      next.from === appliedFrom &&
      next.to === appliedTo;
    if (isSame) void load(1, next);
    else {
      replaceUrlParams({
        actor: next.actorId,
        action: next.action,
        from: next.from,
        to: next.to,
        page: "",
      });
    }
  }

  const appliedLabels = describeAuditFilters(appliedFilters);

  const columns: readonly DataTableColumn<AuditLogItem>[] = [
    {
      key: "createdAt",
      header: "Thời gian (GMT+7)",
      cell: (row) => <time dateTime={row.createdAt}>{formatDate(row.createdAt)}</time>,
    },
    {
      key: "actor",
      header: "Người thực hiện",
      cell: (row) => (
        <span className="font-mono text-sm break-all">{row.actorId ?? "Không xác định"}</span>
      ),
    },
    {
      key: "action",
      header: "Hành động",
      cell: (row) => {
        const name = auditActionName(row.action);
        return (
          <span className="flex flex-col gap-1">
            {name !== null && <span>{name}</span>}
            <code className="text-sm break-all text-muted">{row.action}</code>
          </span>
        );
      },
    },
    {
      key: "target",
      header: "Đối tượng",
      cell: (row) => (
        <span className="font-mono text-sm break-all">
          {[row.targetType, row.targetId].filter(Boolean).join(" · ") || "Không xác định"}
        </span>
      ),
    },
    {
      key: "details",
      header: "Chi tiết",
      cell: (row) => (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label={`Xem trước/sau bản ghi ${row.id}`}
          onClick={() => setSelected(row)}
        >
          Xem trước/sau
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-text">Nhật ký hệ thống</h1>
        <p className="text-muted">
          Tra cứu hoạt động quản trị và kiểm tra nhật ký có bị sửa không.
        </p>
      </header>

      <Card title="Bộ lọc nhật ký" headingLevel={2}>
        <form onSubmit={applyFilters} className="flex flex-col gap-3 sm:gap-4">
          <div className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
            <TextField
              id={actorIdField}
              label="ID người thực hiện"
              value={actorId}
              onChange={(event) => setActorId(event.target.value)}
              placeholder="UUID"
              spellCheck={false}
            />
            <TextField
              id={actionField}
              label="Mã hành động"
              value={action}
              onChange={(event) => setAction(event.target.value.toUpperCase())}
              hint="Chọn trong danh sách gợi ý hoặc nhập mã."
              list={actionListId}
              spellCheck={false}
            />
            <datalist id={actionListId}>
              {AUDIT_ACTION_OPTIONS.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.name}
                </option>
              ))}
            </datalist>
            <TextField
              id={fromField}
              label="Từ thời điểm"
              type="datetime-local"
              hint="Giờ Việt Nam (GMT+7)."
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
            <TextField
              id={toField}
              label="Đến thời điểm"
              type="datetime-local"
              hint="Giờ Việt Nam (GMT+7)."
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2 sm:gap-3">
            <Button type="submit" variant="primary" loading={loading}>
              Lọc nhật ký
            </Button>
            {appliedLabels.length > 0 && (
              <Button
                type="button"
                variant="text"
                onClick={() =>
                  replaceUrlParams({ actor: "", action: "", from: "", to: "", page: "" })
                }
              >
                Xóa bộ lọc
              </Button>
            )}
          </div>
        </form>
      </Card>

      {/* Đổi khoảng thời gian thì bỏ kết quả và lượt kiểm tra của khoảng cũ. */}
      <AuditIntegrityPanel
        key={`${appliedFilters.from}|${appliedFilters.to}`}
        from={appliedFilters.from}
        to={appliedFilters.to}
      />

      {appliedLabels.length > 0 && (
        <p className="text-sm break-words text-muted">
          Đang lọc: <span className="text-text">{appliedLabels.join("; ")}</span>.
        </p>
      )}

      {loadError ? (
        <ErrorAlert
          title="Không tải được nhật ký hệ thống"
          message={loadError.message}
          hint={loadError.hint}
          correlationId={loadError.correlationId}
          onRetry={() => void load(page, appliedFilters)}
        />
      ) : loading && rows.length === 0 ? (
        <LoadingSkeleton variant="table" count={5} />
      ) : rows.length === 0 ? (
        <EmptyState
          headingLevel={2}
          title={
            appliedLabels.length > 0
              ? "Không tìm thấy nhật ký trong bộ lọc này"
              : "Chưa có nhật ký nào"
          }
          description={
            appliedLabels.length > 0
              ? "Mở rộng khoảng thời gian hoặc bỏ bớt điều kiện lọc."
              : "Hoạt động quản trị sẽ được ghi lại và hiện tại đây."
          }
        />
      ) : (
        <DataTable
          caption="Nhật ký hệ thống Đại học Đà Nẵng"
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
        />
      )}
      {!loading && !loadError && meta !== null && (
        <PaginationControls
          meta={meta}
          ariaLabel="Phân trang nhật ký hệ thống"
          itemLabel="bản ghi"
          onPageChange={(nextPage) => replaceUrlParams({ page: pageParam(nextPage) })}
        />
      )}

      <Dialog
        open={selected !== null}
        onClose={() => setSelected(null)}
        title="Chi tiết bản ghi nhật ký"
        description={
          selected
            ? `${auditActionName(selected.action) ?? selected.action} · ${formatDate(selected.createdAt)}`
            : undefined
        }
      >
        {selected && (
          <div className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto overscroll-contain">
            <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="font-medium">Người thực hiện</dt>
                <dd className="break-all">
                  {selected.actorId ?? "Không xác định"} ({selected.actorRole ?? "Không rõ vai trò"}
                  )
                </dd>
              </div>
              <div>
                <dt className="font-medium">Đối tượng</dt>
                <dd className="break-all">
                  {selected.targetType ?? "Không xác định"} ·{" "}
                  {selected.targetId ?? "Không xác định"}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="font-medium">Lý do</dt>
                <dd className="break-words">{selected.reason ?? "Không có"}</dd>
              </div>
            </dl>
            <section aria-labelledby="audit-before-heading">
              <h3 id="audit-before-heading" className="mb-1 font-semibold">
                Dữ liệu trước
              </h3>
              <pre className="overflow-x-auto rounded-md bg-surface-sunken p-3 text-xs">
                {formatJson(selected.beforeData)}
              </pre>
            </section>
            <section aria-labelledby="audit-after-heading">
              <h3 id="audit-after-heading" className="mb-1 font-semibold">
                Dữ liệu sau
              </h3>
              <pre className="overflow-x-auto rounded-md bg-surface-sunken p-3 text-xs">
                {formatJson(selected.afterData)}
              </pre>
            </section>
            <section aria-labelledby="audit-hash-heading">
              <h3 id="audit-hash-heading" className="mb-1 font-semibold">
                Mã kiểm tra
              </h3>
              <p className="break-all font-mono text-xs">
                Bản ghi #{selected.id} · SHA-256 {selected.rowHash}
              </p>
            </section>
          </div>
        )}
      </Dialog>
    </div>
  );
}
