"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ActionError,
  Button,
  ConfirmDialog,
  LoadingSkeleton,
  networkActionError,
  type ActionErrorValue,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  fetchJudgeConflicts,
  JudgeConflictsApiError,
  saveJudgeConflicts,
  type JudgeConflictsResponse,
} from "@/lib/judging/conflicts-client";
import {
  conflictKindLabels,
  hasDuplicateConflict,
  hasUnsavedChanges as compareUnsavedChanges,
  normalizeConflict,
  validateConflict,
  type ConflictKind,
  type JudgeConflict,
} from "@/lib/judging/conflicts-model";

interface Competition {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly status: string;
  readonly coiDeclaredAt: string | null;
}
const dateLabel = (date: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(date));

export function JudgeConflictsWorkspace({
  competitions,
  initialCompetitionId,
}: {
  readonly competitions: readonly Competition[];
  readonly initialCompetitionId: string | null;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState(initialCompetitionId);
  const [data, setData] = useState<JudgeConflictsResponse | null>(null);
  const [draft, setDraft] = useState<JudgeConflict[]>([]);
  const [saved, setSaved] = useState<JudgeConflict[]>([]);
  const [declared, setDeclared] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(Boolean(initialCompetitionId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ActionErrorValue | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [teamId, setTeamId] = useState("");
  const [teamFilter, setTeamFilter] = useState("");
  const [faculty, setFaculty] = useState("");
  const [kind, setKind] = useState<ConflictKind>("SAME_FACULTY");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState<"conflicts" | "empty" | null>(null);
  /** Cuộc thi muốn chuyển sang khi còn mục chưa lưu; chờ người dùng xác nhận. */
  const [pendingSwitch, setPendingSwitch] = useState<string | null>(null);
  const listHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const inFlightRef = useRef(false);
  const requestRef = useRef<AbortController | null>(null);

  useEffect(() => {
    requestRef.current?.abort();
    if (!selected) return;
    const controller = new AbortController();
    requestRef.current = controller;
    void fetchJudgeConflicts(selected, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setDraft(result.conflicts);
        setSaved(result.conflicts);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError({
            message: cause instanceof Error ? cause.message : "Không tải được khai báo.",
          });
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [selected]);

  // Lưu xong thì nút lưu nhường chỗ cho nhãn trạng thái, nên đưa focus về tiêu đề danh sách.
  useEffect(() => {
    if (notice !== null) listHeadingRef.current?.focus();
  }, [notice]);

  function switchTo(competitionId: string) {
    requestRef.current?.abort();
    setPendingSwitch(null);
    setLoading(true);
    setError(null);
    setNotice(null);
    setData(null);
    setDraft([]);
    setSaved([]);
    setTeamId("");
    setTeamFilter("");
    setFaculty("");
    setReason("");
    setSelected(competitionId);
  }

  function add() {
    const item = normalizeConflict({ teamId: teamId || null, faculty, kind, reason });
    const validation = validateConflict(item);
    if (validation) {
      setError({ message: validation });
      return;
    }
    if (hasDuplicateConflict(draft, item)) {
      setError({ message: "Mục xung đột này đã có trong danh sách." });
      return;
    }
    setDraft((current) => [...current, item]);
    setTeamId("");
    setFaculty("");
    setReason("");
    setError(null);
    setNotice(null);
  }

  async function save(items: readonly JudgeConflict[]) {
    if (!selected || inFlightRef.current) return;
    inFlightRef.current = true;
    setSaving(true);
    setError(null);
    setConfirm(null);
    try {
      const result = await saveJudgeConflicts(selected, items);
      setData(result);
      setSaved(result.conflicts);
      setDraft(result.conflicts);
      setDeclared((current) => ({ ...current, [selected]: new Date().toISOString() }));
      setNotice(
        items.length
          ? "Đã lưu khai báo xung đột lợi ích."
          : "Đã xác nhận không có xung đột lợi ích.",
      );
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof JudgeConflictsApiError
          ? cause.body
          : (networkActionError(cause) ?? {
              message: "Không lưu được khai báo. Vui lòng thử lại.",
            }),
      );
    } finally {
      inFlightRef.current = false;
      setSaving(false);
    }
  }

  const selectedCompetition = competitions.find((item) => item.id === selected);
  const hasUnsavedChanges = compareUnsavedChanges(saved, draft);
  const declaredAt = selected ? (declared[selected] ?? selectedCompetition?.coiDeclaredAt) : null;
  const isDeclared = declaredAt !== null;
  const isSaved = isDeclared && !hasUnsavedChanges;
  const hasUnsavedInput =
    hasUnsavedChanges || teamId !== "" || faculty.trim() !== "" || reason.trim() !== "";
  return (
    <div className="w-full min-w-0 px-4 py-5 pb-28 md:px-6 md:pb-6">
      <header className="mb-5">
        <h1 className="text-2xl font-semibold">Khai báo xung đột lợi ích</h1>
        <p className="mt-1 text-sm text-muted">
          Khai báo cho từng cuộc thi trước khi nhận phân công chấm điểm.
        </p>
      </header>
      <section
        aria-label="Chọn cuộc thi"
        className="mb-5 rounded-lg border border-border bg-surface p-4"
      >
        <h2 className="font-semibold">Cuộc thi tham gia</h2>
        {competitions.length === 0 ? (
          <p className="mt-2 text-sm text-muted">
            Bạn chưa tham gia cuộc thi nào với vai trò Giám khảo.
          </p>
        ) : (
          <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {competitions.map((item) => {
              const date = declared[item.id] ?? item.coiDeclaredAt;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected === item.id}
                  onClick={() => {
                    if (saving || selected === item.id) return;
                    if (hasUnsavedInput) setPendingSwitch(item.id);
                    else switchTo(item.id);
                  }}
                  className="min-h-touch min-w-0 rounded-lg border border-border-control p-3 text-left focus:outline-2 focus:outline-primary aria-pressed:border-primary aria-pressed:bg-primary-subtle"
                >
                  <span className="block break-words font-medium [overflow-wrap:anywhere]">
                    {item.title}
                  </span>
                  <StatusBadge
                    status={date ? "APPROVED" : "PENDING"}
                    label={date ? `Đã khai báo · ${dateLabel(date)} GMT+7` : "Chưa khai báo"}
                  />
                </button>
              );
            })}
          </div>
        )}
      </section>
      {loading && <LoadingSkeleton variant="lines" count={5} label="Đang tải khai báo" />}
      <ActionError error={error} title="Không hoàn tất được thao tác" className="mb-4" />
      {notice && (
        <p role="status" className="mb-4 rounded-lg bg-success-subtle p-3 text-success">
          {notice}
        </p>
      )}
      {data && (
        <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section
            aria-labelledby="add-conflict-heading"
            className="min-w-0 rounded-lg border border-border bg-surface p-4 md:p-5"
          >
            <h2 id="add-conflict-heading" className="text-xl font-semibold">
              Thêm mục xung đột
            </h2>
            <CompetitionName title={selectedCompetition?.title} />
            <p className="mt-2 text-sm text-muted">
              Chọn đội dự thi, nhập khoa / đơn vị, hoặc điền cả hai.
            </p>
            <div className="mt-4 space-y-4">
              {data.teams.length > 10 && (
                <label className="block text-sm font-medium">
                  Lọc đội thi
                  <input
                    className="mt-1 min-h-touch w-full rounded-md border border-border-control bg-surface p-2 text-base"
                    value={teamFilter}
                    onChange={(event) => setTeamFilter(event.target.value)}
                  />
                </label>
              )}
              <label className="block text-sm font-medium">
                Đội thi
                <select
                  className="mt-1 min-h-touch w-full rounded-md border border-border-control bg-surface p-2 text-base"
                  value={teamId}
                  onChange={(event) => setTeamId(event.target.value)}
                >
                  <option value="">Không chọn đội</option>
                  {data.teams
                    .filter(
                      (team) =>
                        team.teamId === teamId ||
                        team.name
                          .toLocaleLowerCase("vi-VN")
                          .includes(teamFilter.toLocaleLowerCase("vi-VN")),
                    )
                    .map((team) => (
                      <option key={team.teamId} value={team.teamId}>
                        {team.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="block text-sm font-medium">
                Khoa / đơn vị
                <input
                  maxLength={150}
                  className="mt-1 min-h-touch w-full rounded-md border border-border-control bg-surface p-2 text-base"
                  value={faculty}
                  onChange={(event) => setFaculty(event.target.value)}
                />
              </label>
              <label className="block text-sm font-medium">
                Loại xung đột
                <select
                  className="mt-1 min-h-touch w-full rounded-md border border-border-control bg-surface p-2 text-base"
                  value={kind}
                  onChange={(event) => setKind(event.target.value as ConflictKind)}
                >
                  {Object.entries(conflictKindLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium">
                Lý do <span aria-hidden="true">*</span>
                <textarea
                  required
                  className="mt-1 min-h-24 w-full rounded-md border border-border-control bg-surface p-2 text-base"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
              <Button variant="secondary" onClick={add}>
                Thêm vào danh sách
              </Button>
            </div>
          </section>
          <section
            aria-labelledby="current-conflicts-heading"
            className="min-w-0 rounded-lg border border-border bg-surface p-4 md:p-5"
          >
            <h2
              id="current-conflicts-heading"
              ref={listHeadingRef}
              tabIndex={-1}
              className="text-xl font-semibold focus:outline-none"
            >
              Danh sách xung đột
            </h2>
            <CompetitionName title={selectedCompetition?.title} />
            {draft.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Chưa có mục xung đột nào.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {draft.map((item, index) => (
                  <li
                    key={`${index}-${item.teamId}-${item.faculty}`}
                    className="min-w-0 rounded-md border border-border p-3"
                  >
                    <p className="break-words font-medium [overflow-wrap:anywhere]">
                      {conflictKindLabels[item.kind]}
                    </p>
                    {item.teamId && (
                      <p className="break-words text-sm [overflow-wrap:anywhere]">
                        Đội:{" "}
                        {data.teams.find((team) => team.teamId === item.teamId)?.name ??
                          item.teamId}
                      </p>
                    )}
                    {item.faculty && (
                      <p className="break-words text-sm [overflow-wrap:anywhere]">
                        Khoa / đơn vị: {item.faculty}
                      </p>
                    )}
                    <p className="break-words text-sm [overflow-wrap:anywhere]">
                      Lý do: {item.reason}
                    </p>
                    <Button
                      variant="text"
                      className="mt-2 min-h-touch"
                      aria-label={`Xóa mục xung đột ${index + 1}`}
                      onClick={() => {
                        setDraft((current) => current.filter((_, i) => i !== index));
                        setNotice(null);
                      }}
                    >
                      Xóa
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-5 flex flex-col items-start gap-3">
              {isSaved && declaredAt ? (
                <StatusBadge status="APPROVED" label={`Đã lưu lúc ${dateLabel(declaredAt)}`} />
              ) : (
                <Button
                  loading={saving}
                  onClick={() => setConfirm(draft.length === 0 ? "empty" : "conflicts")}
                >
                  {draft.length > 0 ? "Lưu khai báo xung đột" : "Xác nhận không có xung đột"}
                </Button>
              )}
              {declaredAt && (
                <div className="mt-2 w-full border-t border-border pt-3">
                  <Link href="/judge/assignments" className={actionStyles("secondary")}>
                    Xem bài được phân công
                  </Link>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={() => void save(confirm === "empty" ? [] : draft)}
        title="Xác nhận khai báo xung đột lợi ích"
        description={
          confirm === "empty"
            ? "Bạn xác nhận không có xung đột lợi ích nào trong cuộc thi này và sẵn sàng nhận phân công chấm điểm."
            : "Bài của đội bạn khai báo sẽ được gỡ khỏi danh sách chấm và Ban tổ chức nhận thông báo. Nếu khai theo khoa hoặc đơn vị, Ban tổ chức sẽ rà soát lại."
        }
        confirmLabel={confirm === "empty" ? "Đồng ý xác nhận" : "Đồng ý lưu khai báo"}
        loading={saving}
      />
      <ConfirmDialog
        open={pendingSwitch !== null}
        onClose={() => setPendingSwitch(null)}
        onConfirm={() => {
          if (pendingSwitch !== null) switchTo(pendingSwitch);
        }}
        title="Bỏ nội dung chưa lưu?"
        description={`Khai báo cho ${selectedCompetition?.title ?? "cuộc thi này"} có nội dung chưa lưu. Chuyển sang cuộc thi khác sẽ bỏ nội dung đó.`}
        confirmLabel="Bỏ và chuyển"
        cancelLabel="Ở lại"
      />
    </div>
  );
}

/** Nhắc tên cuộc thi trong từng khối, vì trên điện thoại khối chọn cuộc thi đã trôi khỏi màn hình. */
function CompetitionName({ title }: { readonly title: string | undefined }) {
  if (title === undefined) return null;
  return <p className="mt-1 text-sm font-medium break-words text-text">Cuộc thi: {title}</p>;
}
