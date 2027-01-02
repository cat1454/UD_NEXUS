"use client";
// Hàng đợi của GVHD và đơn vị chủ trì (SC-44, SC-45, R04, R05, R07, T-164).
import { Button, EmptyState } from "@/components/ui";
import { choiceParam, parseChoiceParam, replaceUrlParams } from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import { LimitNotice } from "./parts";
import { ProjectList } from "./project-list";
import { useRefreshOnReturn } from "./use-refresh-on-return";

interface QueueTab {
  readonly status: string;
  readonly label: string;
  readonly empty: string;
}

const QUEUES = {
  ADVISOR: {
    title: "Đề tài hướng dẫn",
    description:
      "Mở đề tài để đọc thuyết minh, rồi xác nhận hướng dẫn hoặc trả về bản nháp kèm lý do.",
    tabs: [
      {
        status: "AWAITING_ADVISOR",
        label: "Chờ xác nhận",
        empty: "Không có đề tài chờ xác nhận hướng dẫn",
      },
      { status: "", label: "Tất cả", empty: "Chưa có đề tài nào chọn bạn hướng dẫn" },
    ],
  },
  UNIT_OFFICER: {
    title: "Xét duyệt đề tài",
    description:
      "Duyệt đề tài đã được giảng viên hướng dẫn xác nhận và ghi kết luận cho đề tài đã nộp báo cáo tổng kết.",
    tabs: [
      {
        status: "AWAITING_UNIT",
        label: "Xét duyệt thuyết minh",
        empty: "Không có thuyết minh chờ duyệt",
      },
      {
        status: "AWAITING_ACCEPTANCE",
        label: "Nghiệm thu",
        empty: "Không có đề tài chờ nghiệm thu",
      },
      { status: "", label: "Tất cả", empty: "Đơn vị chưa có đề tài nào" },
    ],
  },
} as const satisfies Record<
  string,
  { title: string; description: string; tabs: readonly QueueTab[] }
>;

export function ResearchQueueView({
  role,
  notice = null,
}: {
  readonly role: keyof typeof QUEUES;
  readonly notice?: string | null;
}) {
  const queue = QUEUES[role];
  useRefreshOnReturn(notice !== null);
  const tabs: readonly QueueTab[] = queue.tabs;
  const defaultStatus = tabs[0]?.status ?? "";
  const status = parseChoiceParam(
    useUrlParams()("status"),
    tabs.map((tab) => tab.status),
    defaultStatus,
  );
  const current = tabs.find((tab) => tab.status === status) ?? tabs[0];

  return (
    <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-6">
      <header className="flex flex-col gap-1 border-b border-border pb-4">
        <h1 className="text-2xl text-text">{queue.title}</h1>
        <p className="max-w-prose text-muted">{queue.description}</p>
      </header>
      <div
        role="group"
        aria-label="Lọc theo việc cần làm"
        className="inline-flex w-fit flex-wrap gap-1 rounded-md bg-surface-sunken p-1"
      >
        {tabs.map((tab) => {
          const isActive = tab.status === status;
          return (
            <Button
              key={tab.label}
              size="sm"
              variant={isActive ? "primary" : "text"}
              aria-pressed={isActive}
              className={
                isActive
                  ? "shadow-xs"
                  : "not-aria-pressed:text-muted hover:bg-surface/70 hover:text-text"
              }
              onClick={() =>
                replaceUrlParams({ status: choiceParam(tab.status, defaultStatus), page: "" })
              }
            >
              {tab.label}
            </Button>
          );
        })}
      </div>
      <section aria-labelledby="research-queue-heading" className="flex min-w-0 flex-col gap-4">
        <h2 id="research-queue-heading" className="sr-only">
          {current?.label}
        </h2>
        {notice !== null && <LimitNotice>{notice}</LimitNotice>}
        <ProjectList
          key={status}
          status={status}
          role={role}
          empty={<EmptyState title={current?.empty ?? "Không có đề tài"} />}
        />
      </section>
    </div>
  );
}
