"use client";
// Sinh viên tìm và ứng tuyển đề tài giảng viên gợi ý (SC-52, ADR-58).
import { RESEARCH_TOPIC_MESSAGE_MAX_LENGTH } from "@ud-nexus/core/research";
import Link from "next/link";
import { useState, type FormEvent } from "react";

import { ReasonField } from "@/components/admin/reason-field";
import { Button, Dialog, EmptyState, StatusBadge, TextField } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { choiceParam, parseChoiceParam, replaceUrlParams } from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";
import {
  applyToTopic,
  withdrawTopicApplication,
  type ResearchTopicItem,
} from "@/lib/research/topics-client";

import { LINK_CLASS, Notice, PANEL_CLASS, ProblemAlert, useAction } from "./parts";
import { TopicList } from "./topic-list";

const TABS = [
  { scope: "open", label: "Đang mở" },
  { scope: "applied", label: "Đã ứng tuyển" },
] as const;

/** Cắt tại đây thay cho maxLength để ô tìm không hiện bộ đếm ký tự; khớp giới hạn `q` của API-208. */
const KEYWORD_MAX_LENGTH = 120;

const APPLICATION_LABELS = {
  PENDING: { status: "PENDING", label: "Chờ giảng viên trả lời" },
  ACCEPTED: { status: "ACCEPTED", label: "Đã được nhận" },
  DECLINED: { status: "CANCELLED", label: "Không được nhận" },
  WITHDRAWN: { status: "CANCELLED", label: "Đã rút" },
} as const;

export function ResearchTopicsView() {
  const param = useUrlParams();
  const scope = parseChoiceParam(
    param("scope"),
    TABS.map((tab) => tab.scope),
    "open",
  );
  const q = param("q");
  const [keyword, setKeyword] = useState(q);
  const [version, setVersion] = useState(0);
  const [applying, setApplying] = useState<ResearchTopicItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const reload = () => setVersion((value) => value + 1);
  const withdrawal = useAction(reload);

  async function withdraw(topic: ResearchTopicItem) {
    const application = topic.myApplication;
    if (application === null) return;
    setNotice(null);
    if (!(await withdrawal.run(() => withdrawTopicApplication(topic.id, application.id)))) return;
    setNotice(`Đã rút đơn khỏi “${topic.title}”.`);
    reload();
  }

  function search(event: FormEvent) {
    event.preventDefault();
    replaceUrlParams({ q: keyword.trim(), page: "" });
  }

  return (
    <div data-dock-reserve="" className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-6">
      <header className="flex flex-col items-start gap-2">
        <Link href={{ pathname: "/research" }} className={LINK_CLASS}>
          <span aria-hidden="true">←&nbsp;</span>
          Đề tài của tôi
        </Link>
        <h1 className="text-2xl text-text">Đề tài giảng viên gợi ý</h1>
        <p className="max-w-prose text-muted">
          Ứng tuyển đề tài bạn quan tâm. Khi được nhận, bạn là chủ nhiệm và có sẵn bản nháp để viết
          thuyết minh.
        </p>
      </header>
      <div role="group" aria-label="Lọc đề tài gợi ý" className="flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <Button
            key={tab.scope}
            size="sm"
            variant={tab.scope === scope ? "primary" : "secondary"}
            aria-pressed={tab.scope === scope}
            onClick={() => replaceUrlParams({ scope: choiceParam(tab.scope, "open"), page: "" })}
          >
            {tab.label}
          </Button>
        ))}
      </div>
      <form role="search" onSubmit={search} className="flex max-w-xl flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <TextField
            label="Tìm theo tên đề tài hoặc giảng viên"
            type="search"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value.slice(0, KEYWORD_MAX_LENGTH))}
          />
        </div>
        <Button type="submit" variant="secondary">
          Tìm
        </Button>
      </form>
      {notice !== null && <Notice>{notice}</Notice>}
      <ProblemAlert problem={withdrawal.problem} />
      <h2 className="sr-only">{TABS.find((tab) => tab.scope === scope)?.label}</h2>
      <TopicList
        key={`${scope}|${q}`}
        scope={scope}
        q={q}
        version={version}
        empty={<TopicsEmpty scope={scope} isSearching={q !== ""} />}
      >
        {(topic) => (
          <TopicCard
            topic={topic}
            pending={withdrawal.pending}
            onApply={() => {
              setNotice(null);
              setApplying(topic);
            }}
            onWithdraw={() => void withdraw(topic)}
          />
        )}
      </TopicList>
      {applying !== null && (
        <ApplyDialog
          topic={applying}
          onClose={() => setApplying(null)}
          onStale={reload}
          onApplied={() => {
            setNotice(`Đã gửi đơn vào “${applying.title}”. Giảng viên trả lời thì bạn được báo.`);
            setApplying(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function TopicsEmpty({
  scope,
  isSearching,
}: {
  readonly scope: "open" | "applied";
  readonly isSearching: boolean;
}) {
  if (isSearching) {
    return <EmptyState title="Không có đề tài khớp từ khóa" description="Thử từ khóa ngắn hơn." />;
  }
  if (scope === "applied") {
    return (
      <EmptyState
        title="Bạn chưa ứng tuyển đề tài nào"
        description="Chọn một đề tài ở mục Đang mở để gửi đơn."
      />
    );
  }
  return (
    <EmptyState
      title="Chưa có đề tài gợi ý"
      description="Bạn vẫn tự tạo được đề tài và chọn giảng viên hướng dẫn."
      action={
        <Link href={{ pathname: "/research/new" }} className={actionStyles("primary")}>
          Tạo đề tài mới
        </Link>
      }
    />
  );
}

function TopicCard({
  topic,
  pending,
  onApply,
  onWithdraw,
}: {
  readonly topic: ResearchTopicItem;
  readonly pending: boolean;
  readonly onApply: () => void;
  readonly onWithdraw: () => void;
}) {
  const application = topic.myApplication;
  return (
    <article className={PANEL_CLASS}>
      <div className="flex min-w-0 flex-col items-start gap-1">
        {application !== null && <StatusBadge {...APPLICATION_LABELS[application.status]} />}
        <h3 className="max-w-full text-lg break-words text-text">{topic.title}</h3>
        <p className="text-sm text-muted">
          {topic.advisorName}
          {topic.universityName !== null && ` · ${topic.universityName}`}
        </p>
      </div>
      <p className="max-w-prose break-words whitespace-pre-line text-text">{topic.summary}</p>
      {application !== null && application.decisionReason !== null && (
        <p className="break-words text-text">
          <span className="font-medium">Giảng viên trả lời:</span> {application.decisionReason}
        </p>
      )}
      {application === null && topic.status === "OPEN" && (
        <Button className="w-fit" onClick={onApply}>
          Ứng tuyển<span className="sr-only"> {topic.title}</span>
        </Button>
      )}
      {application?.status === "PENDING" && (
        <Button className="w-fit" variant="secondary" loading={pending} onClick={onWithdraw}>
          Rút đơn<span className="sr-only"> {topic.title}</span>
        </Button>
      )}
      {application !== null && application.projectId !== null && (
        <Link
          href={{ pathname: `/research/${application.projectId}` }}
          className={`${actionStyles("primary")} w-fit`}
        >
          Viết thuyết minh
        </Link>
      )}
    </article>
  );
}

function ApplyDialog({
  topic,
  onClose,
  onStale,
  onApplied,
}: {
  readonly topic: ResearchTopicItem;
  readonly onClose: () => void;
  readonly onStale: () => void;
  readonly onApplied: () => void;
}) {
  const [message, setMessage] = useState("");
  const { pending, problem, run } = useAction(onStale);

  async function submit() {
    if (await run(() => applyToTopic(topic.id, message.trim()))) onApplied();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      closeDisabled={pending}
      title="Ứng tuyển đề tài"
      description={topic.title}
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
            disabledReason={message.trim() === "" ? "Nhập lời nhắn để gửi" : undefined}
            onClick={() => void submit()}
          >
            Gửi đơn
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <ProblemAlert problem={problem} inDialog />
        <ReasonField
          id="topic-message"
          label="Lời nhắn cho giảng viên"
          placeholder="Bạn đã học hoặc làm gì liên quan, vì sao muốn làm đề tài này"
          value={message}
          maxLength={RESEARCH_TOPIC_MESSAGE_MAX_LENGTH}
          error={problem?.fields.message ?? null}
          disabled={pending}
          onChange={setMessage}
        />
        <p className="text-sm text-muted">Giảng viên thấy họ tên, trường và lời nhắn của bạn.</p>
      </div>
    </Dialog>
  );
}
