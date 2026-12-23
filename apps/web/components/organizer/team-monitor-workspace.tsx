"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { ErrorAlert } from "@/components/ui/error-alert";
import { LoadingSkeleton } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { TextField } from "@/components/ui/text-field";
import {
  getOrganizerCompetition,
  listMonitoredTeams,
  OrganizerApiError,
  sendTeamReminder,
  type MonitoredTeam,
  type OrganizerApiErrorBody,
  type OrganizerCompetitionDetail,
  type PaginatedResponse,
} from "@/lib/organizer/workspace-api";
import {
  formatOrganizerDate,
  groupLabel,
  MONITOR_GROUPS,
  type MonitorGroup,
} from "@/lib/organizer/workspace-model";
import {
  choiceParam,
  pageParam,
  parseChoiceParam,
  parseIdParam,
  parsePageParam,
  replaceUrlParams,
} from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

const PAGE_SIZE = 20;
const GROUP_VALUES = MONITOR_GROUPS.map((item) => item.value);
const DEFAULT_GROUP: MonitorGroup = "DRAFT_NOT_SUBMITTED";
const SORT_VALUES = ["createdAt,desc", "createdAt,asc", "name,asc", "name,desc"] as const;
const DEFAULT_SORT: (typeof SORT_VALUES)[number] = "createdAt,desc";

function errorBody(error: unknown): OrganizerApiErrorBody {
  if (error instanceof OrganizerApiError) return error.body;
  return {
    statusCode: 0,
    errorCode: "UNKNOWN_ERROR",
    message: "Không thể hoàn thành yêu cầu.",
    hint: "Tải lại danh sách rồi thử lại.",
  };
}

export function TeamMonitorWorkspace({ competitionId }: { readonly competitionId: string }) {
  const [competition, setCompetition] = useState<OrganizerCompetitionDetail | null>(null);
  const [result, setResult] = useState<PaginatedResponse<MonitoredTeam> | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [savingReminder, setSavingReminder] = useState(false);
  const [pageError, setPageError] = useState<OrganizerApiErrorBody | null>(null);
  const [reminderError, setReminderError] = useState<OrganizerApiErrorBody | null>(null);
  const [success, setSuccess] = useState("");
  const param = useUrlParams();
  const group = parseChoiceParam(param("group"), GROUP_VALUES, DEFAULT_GROUP);
  const [reminderGroup, setReminderGroup] = useState<MonitorGroup>("DRAFT_NOT_SUBMITTED");
  const roundId = parseIdParam(param("round"));
  const keyword = param("q");
  const [keywordInput, setKeywordInput] = useState(keyword);
  const [appliedKeyword, setAppliedKeyword] = useState(keyword);
  if (appliedKeyword !== keyword) {
    setAppliedKeyword(keyword);
    setKeywordInput(keyword);
  }
  const sort = parseChoiceParam(param("sort"), SORT_VALUES, DEFAULT_SORT);
  const page = parsePageParam(param("page"));
  const [reminderMessage, setReminderMessage] = useState("");
  const [retryOperation, setRetryOperation] = useState<{ signature: string; key: string } | null>(
    null,
  );

  useEffect(() => {
    // Mỗi bộ lọc (kể cả lần thử lại) có một lần tải riêng. Phản hồi cũ không được
    // cập nhật dữ liệu, lỗi hoặc loading sau khi bộ lọc đổi hay màn hình bị tháo.
    let active = true;
    async function load() {
      setLoading(true);
      setPageError(null);
      try {
        const detail = await getOrganizerCompetition(competitionId);
        if (!active) return;
        setCompetition(detail);
        const teams = await listMonitoredTeams(competitionId, {
          page,
          size: PAGE_SIZE,
          group,
          roundId: roundId || undefined,
          keyword: keyword || undefined,
          sort,
        });
        if (active) setResult(teams);
      } catch (error) {
        if (active) setPageError(errorBody(error));
      } finally {
        if (active) setLoading(false);
      }
    }

    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [competitionId, group, keyword, page, roundId, sort, reloadVersion]);

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    replaceUrlParams({ q: keywordInput.trim(), page: "" });
  }

  async function remind(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const signature = JSON.stringify([reminderGroup, roundId, reminderMessage.trim()]);
    const idempotencyKey =
      retryOperation?.signature === signature ? retryOperation.key : crypto.randomUUID();
    setSavingReminder(true);
    setReminderError(null);
    setSuccess("");
    try {
      const response = await sendTeamReminder(
        competitionId,
        {
          group: reminderGroup,
          roundId: roundId || undefined,
          message: reminderMessage.trim() || undefined,
        },
        idempotencyKey,
      );
      setSuccess(`Đã xếp hàng nhắc hạn cho ${response.recipientCount} thành viên.`);
      setRetryOperation(null);
    } catch (error) {
      setReminderError(errorBody(error));
      setRetryOperation({ signature, key: idempotencyKey });
    } finally {
      setSavingReminder(false);
    }
  }

  const columns = useMemo<readonly DataTableColumn<MonitoredTeam>[]>(
    () => [
      {
        key: "name",
        header: "Đội",
        cell: (team) => <span className="font-medium text-text">{team.name}</span>,
      },
      {
        key: "status",
        header: "Trạng thái",
        cell: (team) => <StatusBadge status={team.teamStatus} />,
      },
      {
        key: "members",
        header: "Thành viên",
        numeric: true,
        cell: (team) => `${team.memberCount} người · ${team.universityCount} trường`,
      },
      {
        key: "submission",
        header: "Bài nộp",
        cell: (team) =>
          team.submissionStatus ? (
            <StatusBadge status={team.submissionStatus} />
          ) : (
            "Chưa có bài nộp"
          ),
      },
      {
        key: "reason",
        header: "Điều kiện",
        cell: (team) => (team.reasons.length ? team.reasons.join("; ") : "Đạt điều kiện"),
      },
      {
        key: "created",
        header: "Ngày tạo",
        cell: (team) => formatOrganizerDate(team.createdAt, false),
      },
    ],
    [],
  );

  if (loading && !result && !pageError)
    return <LoadingSkeleton variant="table" count={6} label="Đang tải danh sách đội" />;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <header>
        <p className="text-sm text-muted">Ban tổ chức · Giám sát đội thi</p>
        <h1 className="mt-1 text-2xl font-semibold text-text">
          {competition?.title ?? "Giám sát đội thi"}
        </h1>
        <p className="mt-1 text-muted">Nhóm hiện chọn: {groupLabel(group)}</p>
      </header>

      {pageError && (
        <ErrorAlert
          title="Không tải được danh sách"
          message={pageError.message}
          hint={pageError.hint}
          correlationId={pageError.correlationId}
          onRetry={() => setReloadVersion((version) => version + 1)}
          retrying={loading}
        />
      )}
      {success && (
        <p
          role="status"
          className="rounded-md border border-success bg-success-subtle p-3 text-text"
        >
          {success}
        </p>
      )}

      <section
        aria-labelledby="team-filter-heading"
        className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 shadow-sm"
      >
        <h2 id="team-filter-heading" className="text-lg font-semibold">
          Lọc và sắp xếp
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
            Nhóm trạng thái
            <select
              className="min-h-touch rounded-md border border-border-control bg-surface px-3 text-base"
              value={group}
              onChange={(event) => {
                replaceUrlParams({
                  group: choiceParam(event.target.value, DEFAULT_GROUP),
                  page: "",
                });
              }}
            >
              {MONITOR_GROUPS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
            Vòng thi
            <select
              className="min-h-touch rounded-md border border-border-control bg-surface px-3 text-base"
              value={roundId}
              onChange={(event) => {
                replaceUrlParams({ round: event.target.value, page: "" });
              }}
            >
              <option value="">Vòng hiện tại</option>
              {competition?.rounds.map((round) => (
                <option key={round.id} value={round.id}>
                  Vòng {round.seq}: {round.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
            Sắp xếp
            <select
              className="min-h-touch rounded-md border border-border-control bg-surface px-3 text-base"
              value={sort}
              onChange={(event) => {
                replaceUrlParams({
                  sort: choiceParam(event.target.value, DEFAULT_SORT),
                  page: "",
                });
              }}
            >
              <option value="createdAt,desc">Mới tạo trước</option>
              <option value="createdAt,asc">Cũ tạo trước</option>
              <option value="name,asc">Tên A–Z</option>
              <option value="name,desc">Tên Z–A</option>
            </select>
          </label>
        </div>
        <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={applySearch}>
          <TextField
            className="flex-1"
            label="Tìm tên đội"
            maxLength={100}
            value={keywordInput}
            onChange={(event) => setKeywordInput(event.target.value)}
          />
          <Button type="submit" variant="secondary">
            Tìm kiếm
          </Button>
        </form>
      </section>

      <section aria-labelledby="teams-heading" aria-busy={loading} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="teams-heading" className="text-lg font-semibold">
              Danh sách đội
            </h2>
            <p className="text-sm text-muted">
              {result?.meta.total ?? 0} đội · Trang {result?.meta.page ?? page}/
              {Math.max(result?.meta.totalPages ?? 1, 1)}
            </p>
          </div>
          {loading && (
            <span role="status" className="text-sm text-muted">
              Đang cập nhật…
            </span>
          )}
        </div>
        {result && (
          <DataTable
            caption="Đội thi trong nhóm đã lọc"
            columns={columns}
            rows={result.data}
            rowKey={(team) => team.teamId}
            empty="Không có đội phù hợp với nhóm và bộ lọc hiện tại."
          />
        )}
        {result && result.meta.totalPages > 1 && (
          <nav
            aria-label="Phân trang đội thi"
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <Button
              variant="secondary"
              disabledReason={page <= 1 ? "Đang ở trang đầu." : undefined}
              onClick={() => replaceUrlParams({ page: pageParam(page - 1) })}
            >
              Trang trước
            </Button>
            <span aria-live="polite">
              Trang {result.meta.page} / {result.meta.totalPages}
            </span>
            <Button
              variant="secondary"
              disabledReason={page >= result.meta.totalPages ? "Đang ở trang cuối." : undefined}
              onClick={() => replaceUrlParams({ page: pageParam(page + 1) })}
            >
              Trang sau
            </Button>
          </nav>
        )}
      </section>

      <section
        aria-labelledby="reminder-heading"
        className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 shadow-sm"
      >
        <div>
          <h2 id="reminder-heading" className="text-lg font-semibold">
            Nhắc hạn theo nhóm
          </h2>
          <p className="mt-1 text-sm text-muted">
            Gửi nhắc đến thành viên các đội trong nhóm được chọn. Nếu mất kết nối, bấm gửi lại sẽ
            không nhắc trùng. Mỗi nhóm nhắc lại được sau 60 phút.
          </p>
        </div>
        {reminderError && (
          <ErrorAlert
            title={
              reminderError.errorCode === "RATE_LIMITED"
                ? "Chưa gửi lời nhắc"
                : "Chưa xác nhận được kết quả gửi nhắc"
            }
            message={reminderError.message}
            hint={reminderError.hint}
            correlationId={reminderError.correlationId}
            blocking
          />
        )}
        <form
          className="grid gap-4 md:grid-cols-[1fr_2fr_auto] md:items-end"
          onSubmit={(event) => void remind(event)}
        >
          <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
            Nhóm nhận nhắc
            <select
              className="min-h-touch rounded-md border border-border-control bg-surface px-3 text-base"
              value={reminderGroup}
              onChange={(event) => setReminderGroup(event.target.value as MonitorGroup)}
            >
              {MONITOR_GROUPS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <TextField
            label="Nội dung tùy chỉnh (không bắt buộc)"
            maxLength={500}
            value={reminderMessage}
            onChange={(event) => setReminderMessage(event.target.value)}
            hint="Để trống để dùng nội dung nhắc hạn mặc định."
          />
          <Button type="submit" loading={savingReminder}>
            Gửi nhắc hạn
          </Button>
        </form>
      </section>
    </div>
  );
}
