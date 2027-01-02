"use client";
// Không gian đề tài: thuyết minh, cộng sự, việc tiếp theo và lịch sử (SC-43, T-164).
import Link from "next/link";
import { useCallback, useState } from "react";

import { actionStyles } from "@/components/ui/action-styles";
import {
  inviteResearchMember,
  searchResearchCandidates,
  type ResearchProjectDetail,
} from "@/lib/research/api-client";
import { availableAction, lastReturn } from "@/lib/research/view-model";
import { formatVietnamDateTime } from "@/lib/teams/view-models";

import { CompetitionDraftDialog } from "./competition-draft-dialog";
import { DecisionPanel } from "./decision-panel";
import { LookupSearch } from "./lookup-field";
import {
  MemberList,
  Notice,
  Panel,
  ProblemAlert,
  ProjectHeader,
  ProjectHistory,
  ProjectLoader,
  ProposalDetails,
  useAction,
  useProject,
} from "./parts";
import { ProposalForm } from "./proposal-form";
import { useRefreshOnReturn } from "./use-refresh-on-return";

export function ResearchProjectView({
  projectId,
  advisorFullText = null,
}: {
  readonly projectId: string;
  readonly advisorFullText?: string | null;
}) {
  const state = useProject(projectId);
  const [notice, setNotice] = useState<string | null>(null);
  const { reload } = state;
  useRefreshOnReturn(advisorFullText !== null);
  const handleChanged = useCallback(
    (message: string) => {
      setNotice(message);
      reload();
    },
    [reload],
  );

  return (
    <ProjectLoader state={state}>
      {(project) => (
        <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-6">
          <ProjectHeader
            project={project}
            back={{ href: "/research", label: "Danh sách đề tài" }}
          />
          {notice !== null && <Notice>{notice}</Notice>}
          <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
            <div className="flex min-w-0 flex-col gap-6">
              <NextStep
                project={project}
                advisorFullText={advisorFullText}
                onChanged={handleChanged}
                onStale={reload}
              />
              <Panel id="research-proposal" title="Thuyết minh">
                {availableAction(project) === "EDIT" ? (
                  <ProposalForm project={project} onChanged={handleChanged} onStale={reload} />
                ) : (
                  <ProposalDetails project={project} />
                )}
              </Panel>
            </div>
            <div className="flex min-w-0 flex-col gap-6">
              <MembersPanel project={project} onChanged={handleChanged} onStale={reload} />
              <LinksPanel project={project} />
              <Panel id="research-history" title="Lịch sử xét duyệt">
                <ProjectHistory project={project} />
              </Panel>
            </div>
          </div>
        </div>
      )}
    </ProjectLoader>
  );
}

interface SectionProps {
  readonly project: ResearchProjectDetail;
  readonly advisorFullText?: string | null;
  readonly onChanged: (notice: string) => void;
  readonly onStale: () => void;
}

/** Việc cần làm ngay của người xem; đề tài đang chờ bên khác thì chỉ nêu đang chờ ai. */
function NextStep({ project, advisorFullText, onChanged, onStale }: SectionProps) {
  const action = availableAction(project);
  const returned = lastReturn(project);
  if (action === "ADVISOR" || action === "UNIT" || action === "ACCEPTANCE") {
    return (
      <Panel id="research-next" title="Việc cần bạn xử lý">
        {action === "ACCEPTANCE" && <ReportLink project={project} label="Mở báo cáo tổng kết" />}
        <DecisionPanel
          project={project}
          advisorFullText={advisorFullText}
          onChanged={onChanged}
          onStale={onStale}
        />
      </Panel>
    );
  }
  if (returned !== null) {
    return (
      <Panel
        id="research-next"
        title={
          returned.stage === "ADVISOR"
            ? "Giảng viên hướng dẫn đã trả về bản nháp"
            : "Đơn vị đã trả về bản nháp"
        }
      >
        <p className="break-words whitespace-pre-line text-text">{returned.reason}</p>
        <p className="text-sm text-muted">
          {returned.actorName} · {formatVietnamDateTime(returned.createdAt)}
        </p>
        {action === "EDIT" && (
          <p className="text-text">
            Sửa thuyết minh bên dưới rồi gửi lại cho giảng viên hướng dẫn.
          </p>
        )}
      </Panel>
    );
  }
  if (project.status === "ACTIVE" || project.report !== null) {
    return (
      <Panel id="research-next" title="Báo cáo và nghiệm thu">
        <p className="text-text">
          {action === "REPORT"
            ? "Đề tài đang thực hiện. Nộp báo cáo tổng kết khi nhóm hoàn thành."
            : project.report === null
              ? "Đề tài đang thực hiện, chủ nhiệm chưa nộp báo cáo tổng kết."
              : project.acceptance === null
                ? "Báo cáo tổng kết đang chờ đơn vị chủ trì nghiệm thu, tức là đánh giá đạt hay không đạt."
                : "Đơn vị chủ trì đã ghi kết luận nghiệm thu."}
        </p>
        <ReportLink
          project={project}
          label={action === "REPORT" ? "Nộp báo cáo tổng kết" : "Xem báo cáo và nghiệm thu"}
        />
      </Panel>
    );
  }
  if (project.status === "DRAFT") return null;
  const waitingFor =
    project.status === "AWAITING_ADVISOR" ? project.advisor?.displayName : project.unit?.name;
  return (
    <Panel id="research-next" title="Đang chờ xét duyệt">
      <p className="text-text">
        {waitingFor ?? "Người duyệt"} đang xem xét thuyết minh. Nhóm chưa cần làm gì.
      </p>
    </Panel>
  );
}

function ReportLink({
  project,
  label,
}: {
  readonly project: ResearchProjectDetail;
  readonly label: string;
}) {
  return (
    <Link
      href={{ pathname: `/research/${project.id}/report` }}
      className={`${actionStyles("secondary")} w-fit`}
    >
      {label}
    </Link>
  );
}

function MembersPanel({ project, onChanged, onStale }: SectionProps) {
  const canInvite = availableAction(project) === "EDIT";
  const { pending, problem, run } = useAction(onStale);
  const projectId = project.id;
  const search = useCallback(
    async (term: string, signal: AbortSignal) =>
      (await searchResearchCandidates(projectId, term, signal)).data.map((row) => ({
        id: row.userId,
        name: row.displayName,
      })),
    [projectId],
  );
  return (
    <Panel id="research-members" title="Cộng sự">
      <MemberList project={project} />
      {canInvite && (
        <>
          <ProblemAlert problem={problem} />
          <LookupSearch
            // Mời xong thì tải lại danh sách ứng viên để người vừa mời không còn hiện.
            key={project.members.length}
            label="Tìm sinh viên để mời"
            hint="Chỉ gồm sinh viên đang bật sẵn sàng ghép đội."
            emptyText="Không có sinh viên phù hợp."
            actionLabel="Mời"
            pending={pending}
            search={search}
            onPick={(option) => {
              void run(() => inviteResearchMember(projectId, option.id)).then((isInvited) => {
                if (isInvited) onChanged(`Đã mời ${option.name}.`);
              });
            }}
          />
        </>
      )}
    </Panel>
  );
}

function LinksPanel({ project }: { readonly project: ResearchProjectDetail }) {
  const canDevelop =
    project.myRoles.includes("LEAD") &&
    project.status === "CLOSED" &&
    project.acceptance?.outcome === "PASS";
  if (project.competitionLinks.length === 0 && !canDevelop) return null;
  return (
    <Panel id="research-links" title="Đội thi liên kết">
      {project.competitionLinks.length === 0 ? (
        <p className="text-sm text-muted">Đề tài chưa có đội thi nào.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {project.competitionLinks.map((link) => (
            <li key={`${link.teamId}-${link.direction}`} className="flex min-w-0 flex-col">
              <Link
                href={{ pathname: `/teams/${link.teamId}` }}
                className="inline-flex min-h-touch items-center break-words text-primary underline underline-offset-4 md:min-h-target"
              >
                {link.teamName}
              </Link>
              <span className="text-sm text-muted">
                {link.competitionTitle} ·{" "}
                {link.direction === "TO_COMPETITION"
                  ? "đội tạo từ đề tài này"
                  : "đề tài tạo từ đội này"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canDevelop && <CompetitionDraftDialog projectId={project.id} />}
    </Panel>
  );
}
