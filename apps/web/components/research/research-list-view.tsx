"use client";
// Danh sách đề tài và lời mời cộng sự (SC-42, R02, R08, T-164).
import {
  RESEARCH_PROJECT_STATUSES,
  RESEARCH_VIEWER_ROLES,
  type ResearchViewerRole,
} from "@ud-nexus/core/research";
import Link from "next/link";
import { useEffect, useId, useState, type ReactNode } from "react";

import { Button, EmptyState } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import {
  listMyResearchInvitations,
  respondResearchInvitation,
  type ResearchInvitation,
} from "@/lib/research/api-client";
import { RESEARCH_ROLE_LABELS, RESEARCH_STATUS_LABELS } from "@/lib/research/view-model";
import { parseChoiceParam, replaceUrlParams } from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import { LINK_CLASS, Notice, Panel, ProblemAlert, SELECT_CLASS, useAction } from "./parts";
import { ProjectList } from "./project-list";

const STUDENT_ROLES: readonly ResearchViewerRole[] = ["LEAD", "MEMBER"];

export function ResearchListView({ isStudent }: { readonly isStudent: boolean }) {
  const param = useUrlParams();
  const roles = isStudent ? STUDENT_ROLES : RESEARCH_VIEWER_ROLES;
  const status = parseChoiceParam(param("status"), ["", ...RESEARCH_PROJECT_STATUSES], "");
  const role = parseChoiceParam(param("role"), ["", ...roles], "");
  const [version, setVersion] = useState(0);
  const isFiltered = status !== "" || role !== "";
  const createLink = isStudent ? (
    <Link href={{ pathname: "/research/new" }} className={actionStyles("primary")}>
      Tạo đề tài mới
    </Link>
  ) : null;

  return (
    <div data-dock-reserve="" className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl text-text">Nghiên cứu khoa học</h1>
          <p className="text-muted">Đề tài bạn chủ nhiệm, tham gia hoặc phụ trách xét duyệt.</p>
        </div>
        {isStudent && (
          <div className="flex flex-wrap gap-3">
            <Link href={{ pathname: "/research/topics" }} className={actionStyles("secondary")}>
              Đề tài giảng viên gợi ý
            </Link>
            {createLink}
          </div>
        )}
      </header>

      {isStudent && <InvitationsPanel onAccepted={() => setVersion((value) => value + 1)} />}

      <section aria-label="Đề tài của tôi" className="flex min-w-0 flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 sm:max-w-md">
          <Filter
            label="Trạng thái"
            value={status}
            onChange={(next) => replaceUrlParams({ status: next, page: "" })}
          >
            {RESEARCH_PROJECT_STATUSES.map((value) => (
              <option key={value} value={value}>
                {RESEARCH_STATUS_LABELS[value]}
              </option>
            ))}
          </Filter>
          <Filter
            label="Vai trò của tôi"
            value={role}
            onChange={(next) => replaceUrlParams({ role: next, page: "" })}
          >
            {roles.map((value) => (
              <option key={value} value={value}>
                {RESEARCH_ROLE_LABELS[value]}
              </option>
            ))}
          </Filter>
        </div>
        <h2 className="sr-only">Danh sách đề tài</h2>
        <ProjectList
          key={`${status}|${role}|${version}`}
          status={status}
          role={role}
          empty={
            isFiltered ? (
              <EmptyState
                title="Không có đề tài khớp bộ lọc"
                description="Thử chọn trạng thái hoặc vai trò khác."
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      replaceUrlParams({ status: "", role: "", page: "" });
                    }}
                  >
                    Xóa bộ lọc
                  </Button>
                }
              />
            ) : (
              <EmptyState
                title="Bạn chưa tham gia đề tài NCKH nào"
                description={
                  isStudent
                    ? "Tạo đề tài để mời cộng sự và gửi thuyết minh cho giảng viên hướng dẫn."
                    : "Đề tài hiện ở đây khi tới lượt bạn xem xét."
                }
                action={createLink}
              />
            )
          }
        />
      </section>
    </div>
  );
}

function Filter({
  label,
  value,
  onChange,
  children,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={SELECT_CLASS}
      >
        <option value="">Tất cả</option>
        {children}
      </select>
    </div>
  );
}

function InvitationsPanel({ onAccepted }: { readonly onAccepted: () => void }) {
  const [invitations, setInvitations] = useState<readonly ResearchInvitation[]>([]);
  const [hasFailed, setHasFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [joined, setJoined] = useState<ResearchInvitation | null>(null);
  const reload = () => setAttempt((value) => value + 1);
  const { pending, problem, run } = useAction(reload);

  useEffect(() => {
    const controller = new AbortController();
    listMyResearchInvitations(controller.signal).then(
      (page) => {
        if (controller.signal.aborted) return;
        setInvitations(page.data);
        setHasFailed(false);
      },
      () => {
        if (!controller.signal.aborted) setHasFailed(true);
      },
    );
    return () => controller.abort();
  }, [attempt]);

  async function respond(invitation: ResearchInvitation, accept: boolean) {
    if (!(await run(() => respondResearchInvitation(invitation, accept)))) return;
    setJoined(accept ? invitation : null);
    reload();
    if (accept) onAccepted();
  }

  if (invitations.length === 0 && !hasFailed && joined === null && problem === null) return null;
  return (
    <Panel id="research-invitations" title="Lời mời của tôi">
      <ProblemAlert problem={problem} />
      {hasFailed && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-danger">Không tải được lời mời.</p>
          <Button size="sm" variant="secondary" onClick={reload}>
            Tải lại lời mời
          </Button>
        </div>
      )}
      {joined !== null && (
        <>
          <Notice>Bạn đã tham gia đề tài.</Notice>
          <Link href={{ pathname: `/research/${joined.projectId}` }} className={LINK_CLASS}>
            Mở {joined.projectTitle}
          </Link>
        </>
      )}
      <ul className="flex flex-col divide-y divide-border">
        {invitations.map((invitation) => (
          <li
            key={invitation.inviteId}
            className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
          >
            <div className="min-w-0">
              <p className="font-medium break-words text-text">{invitation.projectTitle}</p>
              <p className="text-sm text-muted">{invitation.inviterName} mời bạn làm cộng sự</p>
            </div>
            <div className="flex gap-3">
              <Button
                size="sm"
                variant="secondary"
                loading={pending}
                aria-label={`Từ chối lời mời ${invitation.projectTitle}`}
                onClick={() => void respond(invitation, false)}
              >
                Từ chối
              </Button>
              <Button
                size="sm"
                loading={pending}
                aria-label={`Nhận lời mời ${invitation.projectTitle}`}
                onClick={() => void respond(invitation, true)}
              >
                Nhận lời
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
