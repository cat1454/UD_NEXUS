"use client";
// Giảng viên đăng đề tài gợi ý và trả lời đơn ứng tuyển (SC-53, ADR-58).
import {
  RESEARCH_TEXT_MAX_LENGTH,
  RESEARCH_TITLE_MAX_LENGTH,
  RESEARCH_TOPIC_REASON_MAX_LENGTH,
} from "@ud-nexus/core/research";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ReasonField } from "@/components/admin/reason-field";
import {
  LimitNotice,
  Notice,
  PANEL_CLASS,
  ProblemAlert,
  useAction,
} from "@/components/research/parts";
import { useRefreshOnReturn } from "@/components/research/use-refresh-on-return";
import { TopicList } from "@/components/research/topic-list";
import {
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  StatusBadge,
  TextField,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import {
  acceptedStudentsText,
  advisorFullText,
  type AdvisorSlots,
} from "@/lib/research/advisor-slots";
import {
  createResearchTopic,
  decideTopicApplication,
  listTopicApplications,
  updateResearchTopic,
  type ResearchTopicApplicationItem,
  type ResearchTopicItem,
} from "@/lib/research/topics-client";
import { formatVietnamDateTime } from "@/lib/teams/view-models";

const APPLICATION_LABELS = {
  PENDING: { status: "PENDING", label: "Đang chờ" },
  ACCEPTED: { status: "ACCEPTED", label: "Đã nhận" },
  DECLINED: { status: "CANCELLED", label: "Đã từ chối" },
  WITHDRAWN: { status: "CANCELLED", label: "Đã rút" },
} as const;

type Editing = { readonly topic: ResearchTopicItem | null };

export function LecturerTopicsView({ slots }: { readonly slots: AdvisorSlots }) {
  const router = useRouter();
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [closing, setClosing] = useState<ResearchTopicItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const reload = () => setVersion((value) => value + 1);
  const closeAction = useAction(reload);
  const fullText = advisorFullText(slots);
  useRefreshOnReturn(fullText !== null);

  function finish(message: string) {
    setNotice(message);
    reload();
    router.refresh();
  }

  async function closeTopic(topic: ResearchTopicItem) {
    const isClosed = await closeAction.run(() =>
      updateResearchTopic(topic.id, { status: "CLOSED" }),
    );
    setClosing(null);
    if (isClosed) finish(`Đã đóng “${topic.title}”.`);
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl text-text">Đề tài gợi ý</h1>
          <p className="max-w-prose text-muted">
            Đăng đề tài để sinh viên ứng tuyển. Bạn nhận một sinh viên làm chủ nhiệm, người đó mời
            thêm cộng sự và gửi thuyết minh cho bạn xác nhận.
          </p>
        </div>
        <Button onClick={() => setEditing({ topic: null })}>Đăng đề tài</Button>
      </header>
      {notice !== null && <Notice>{notice}</Notice>}
      {slots.accepted > 0 && (
        <div className="flex items-start gap-2.5 rounded-md border border-info/30 bg-info-subtle px-3.5 py-2.5 text-sm text-text">
          <Icon name="info" className="mt-0.5 size-4 shrink-0 text-info" />
          <p className="max-w-prose">{acceptedStudentsText(slots)}</p>
        </div>
      )}
      <ProblemAlert problem={closeAction.problem} />
      {fullText !== null && <LimitNotice>{fullText}</LimitNotice>}
      <h2 className="sr-only">Đề tài bạn đã đăng</h2>
      <TopicList
        scope="mine"
        version={version}
        empty={
          <EmptyState
            title="Bạn chưa đăng đề tài nào"
            description="Nêu vấn đề cần nghiên cứu và điều bạn mong ở sinh viên."
          />
        }
      >
        {(topic) => (
          <article
            className={cx(PANEL_CLASS, topic.status === "OPEN" && "border-l-4 border-l-primary")}
          >
            <div className="flex min-w-0 flex-col items-start gap-1">
              <StatusBadge
                status={topic.status}
                label={topic.status === "OPEN" ? "Đang nhận đơn" : "Đã đóng"}
              />
              <h3 className="max-w-full text-lg break-words text-text">{topic.title}</h3>
              <p className="text-sm text-muted">
                Đăng lúc {formatVietnamDateTime(topic.createdAt)}
              </p>
            </div>
            <p className="max-w-prose break-words whitespace-pre-line text-text">{topic.summary}</p>
            {topic.status === "OPEN" && (
              <div className="flex flex-wrap gap-3">
                <Button size="sm" variant="secondary" onClick={() => setEditing({ topic })}>
                  Sửa<span className="sr-only"> {topic.title}</span>
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setClosing(topic)}>
                  Đóng đề tài<span className="sr-only"> {topic.title}</span>
                </Button>
              </div>
            )}
            <TopicApplications
              topic={topic}
              version={version}
              isFull={fullText !== null}
              onDecided={finish}
              onStale={reload}
            />
          </article>
        )}
      </TopicList>
      {editing !== null && (
        <TopicDialog
          topic={editing.topic}
          onClose={() => setEditing(null)}
          onStale={reload}
          onSaved={() => {
            finish(editing.topic === null ? "Đã đăng đề tài." : "Đã lưu thay đổi.");
            setEditing(null);
          }}
        />
      )}
      <ConfirmDialog
        open={closing !== null}
        onClose={() => setClosing(null)}
        onConfirm={() => {
          if (closing !== null) void closeTopic(closing);
        }}
        title="Đóng đề tài gợi ý?"
        description="Các đơn đang chờ sẽ bị từ chối và sinh viên được báo. Bạn không mở lại được."
        confirmLabel="Đóng đề tài"
        confirmVariant="danger"
        loading={closeAction.pending}
      />
    </div>
  );
}

function TopicDialog({
  topic,
  onClose,
  onStale,
  onSaved,
}: {
  readonly topic: ResearchTopicItem | null;
  readonly onClose: () => void;
  readonly onStale: () => void;
  readonly onSaved: () => void;
}) {
  const [title, setTitle] = useState(topic?.title ?? "");
  const [summary, setSummary] = useState(topic?.summary ?? "");
  const { pending, problem, run } = useAction(onStale);
  const isIncomplete = title.trim() === "" || summary.trim() === "";

  async function save() {
    const body = { title: title.trim(), summary: summary.trim() };
    const isSaved = await run(() =>
      topic === null ? createResearchTopic(body) : updateResearchTopic(topic.id, body),
    );
    if (isSaved) onSaved();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      closeDisabled={pending}
      title={topic === null ? "Đăng đề tài gợi ý" : "Sửa đề tài gợi ý"}
      footer={
        <>
          <Button
            variant="secondary"
            disabledReason={pending ? "Đang gửi" : undefined}
            onClick={onClose}
          >
            Hủy
          </Button>
          <Button
            loading={pending}
            disabledReason={isIncomplete ? "Nhập tên và mô tả đề tài" : undefined}
            onClick={() => void save()}
          >
            {topic === null ? "Đăng" : "Lưu"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <ProblemAlert problem={problem} inDialog />
        <TextField
          label="Tên đề tài"
          required
          maxLength={RESEARCH_TITLE_MAX_LENGTH}
          value={title}
          error={problem?.fields.title}
          disabled={pending}
          onChange={(event) => setTitle(event.target.value)}
        />
        <ReasonField
          id="topic-summary"
          label="Mô tả"
          placeholder="Vấn đề, kết quả mong muốn và kỹ năng cần có"
          value={summary}
          maxLength={RESEARCH_TEXT_MAX_LENGTH}
          error={problem?.fields.summary ?? null}
          disabled={pending}
          onChange={setSummary}
        />
      </div>
    </Dialog>
  );
}

function TopicApplications({
  topic,
  version,
  isFull,
  onDecided,
  onStale,
}: {
  readonly topic: ResearchTopicItem;
  readonly version: number;
  readonly isFull: boolean;
  readonly onDecided: (message: string) => void;
  readonly onStale: () => void;
}) {
  const [isOpen, setIsOpen] = useState((topic.pendingCount ?? 0) > 0);
  const [items, setItems] = useState<readonly ResearchTopicApplicationItem[] | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<{
    readonly application: ResearchTopicApplicationItem;
    readonly accept: boolean;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const controller = new AbortController();
    listTopicApplications(topic.id, controller.signal).then(
      (page) => {
        if (controller.signal.aborted) return;
        setItems(page.data);
        setHasFailed(false);
      },
      () => {
        if (!controller.signal.aborted) setHasFailed(true);
      },
    );
    return () => controller.abort();
  }, [isOpen, topic.id, version, attempt]);

  const panelId = `applications-${topic.id}`;
  return (
    <div className="flex min-w-0 flex-col gap-3 border-t border-border pt-4">
      <Button
        size="sm"
        variant="secondary"
        className="w-fit"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setIsOpen((value) => !value)}
      >
        {isOpen ? "Ẩn đơn ứng tuyển" : "Xem đơn ứng tuyển"} ({topic.pendingCount ?? 0} đang chờ)
        <span className="sr-only"> {topic.title}</span>
      </Button>
      <div id={panelId} hidden={!isOpen}>
        {hasFailed && (
          <ErrorAlert
            message="Không tải được đơn ứng tuyển."
            onRetry={() => setAttempt((value) => value + 1)}
          />
        )}
        {!hasFailed && items === null && (
          <LoadingSkeleton variant="lines" count={1} label="Đang tải đơn ứng tuyển" />
        )}
        {!hasFailed && items?.length === 0 && <p className="text-muted">Chưa có đơn nào.</p>}
        {!hasFailed && items !== null && items.length > 0 && (
          <ul className="flex flex-col divide-y divide-border">
            {items.map((application) => (
              <li key={application.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 break-words text-text">
                    <span className="font-medium">{application.applicantName}</span>
                    {application.universityName !== null && (
                      <span className="text-muted"> · {application.universityName}</span>
                    )}
                  </p>
                  <StatusBadge {...APPLICATION_LABELS[application.status]} />
                </div>
                <p className="max-w-prose break-words whitespace-pre-line text-text">
                  {application.message ?? "Lời nhắn đã xóa."}
                </p>
                {application.status === "PENDING" && (
                  <div className="flex flex-wrap gap-3">
                    <Button
                      size="sm"
                      disabledReason={isFull ? "Đã đủ số đề tài hướng dẫn." : undefined}
                      onClick={() => setSelected({ application, accept: true })}
                    >
                      Nhận<span className="sr-only"> {application.applicantName}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setSelected({ application, accept: false })}
                    >
                      Từ chối<span className="sr-only"> {application.applicantName}</span>
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {selected !== null && (
        <DecisionDialog
          topicId={topic.id}
          {...selected}
          onClose={() => setSelected(null)}
          onStale={onStale}
          onDecided={() => {
            const name = selected.application.applicantName;
            setSelected(null);
            onDecided(
              selected.accept
                ? `Đã nhận ${name}. Đề tài sẽ hiện ở Đề tài hướng dẫn khi sinh viên gửi thuyết minh.`
                : `Đã từ chối đơn của ${name}.`,
            );
          }}
        />
      )}
    </div>
  );
}

function DecisionDialog({
  topicId,
  application,
  accept,
  onClose,
  onStale,
  onDecided,
}: {
  readonly topicId: string;
  readonly application: ResearchTopicApplicationItem;
  readonly accept: boolean;
  readonly onClose: () => void;
  readonly onStale: () => void;
  readonly onDecided: () => void;
}) {
  const [reason, setReason] = useState("");
  const { pending, problem, run } = useAction(onStale);

  async function decide() {
    if (await run(() => decideTopicApplication(topicId, application.id, accept, reason))) {
      onDecided();
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      closeDisabled={pending}
      title={
        accept
          ? `Nhận ${application.applicantName} làm chủ nhiệm?`
          : `Từ chối đơn của ${application.applicantName}?`
      }
      description={
        accept
          ? "Đề tài gợi ý sẽ đóng, các đơn còn lại bị từ chối. Sinh viên có ngay bản nháp để viết thuyết minh."
          : "Sinh viên không gửi lại đơn vào đề tài này được."
      }
      footer={
        <>
          <Button
            variant="secondary"
            disabledReason={pending ? "Đang gửi" : undefined}
            onClick={onClose}
          >
            Hủy
          </Button>
          <Button
            variant={accept ? "primary" : "danger"}
            loading={pending}
            onClick={() => void decide()}
          >
            {accept ? "Nhận sinh viên" : "Từ chối đơn"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <ProblemAlert problem={problem} inDialog />
        <ReasonField
          id="topic-decision-reason"
          label="Lời nhắn cho sinh viên (không bắt buộc)"
          placeholder={
            accept ? "Ví dụ: hẹn gặp thứ Hai để bàn hướng làm" : "Ví dụ: cần người biết C"
          }
          value={reason}
          maxLength={RESEARCH_TOPIC_REASON_MAX_LENGTH}
          error={problem?.fields.reason ?? null}
          disabled={pending}
          required={false}
          onChange={setReason}
        />
      </div>
    </Dialog>
  );
}
