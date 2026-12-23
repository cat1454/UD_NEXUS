"use client";
// Đề tài NCKH liên kết với đội và thao tác phát triển đội thành đề tài (SC-47, R10, QT16, QT17, T-163).
import { RESEARCH_TEXT_MAX_LENGTH } from "@ud-nexus/core/research";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";

import { ReasonField } from "@/components/admin/reason-field";
import { Button, ConfirmDialog } from "@/components/ui";
import {
  createResearchDraftFromTeam,
  listTeamResearchProjects,
  type ResearchProjectListItem,
} from "@/lib/research/api-client";
import type { TeamSpaceData } from "@/lib/teams/api-client";

import { LINK_CLASS, Panel, ProblemAlert, ResearchBadge, useAction } from "./parts";

const ignoreStale = () => undefined;

type LinkedTeam = Pick<TeamSpaceData, "teamId" | "myRole" | "status" | "projectSummary">;

/** Ẩn khi người xem không có đề tài nào đọc được và cũng không được tạo đề tài. */
export function TeamResearchPanel({ team }: { readonly team: LinkedTeam }) {
  const [projects, setProjects] = useState<readonly ResearchProjectListItem[]>([]);
  const [hasFailed, setHasFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const canDevelop = team.myRole === "LEADER" && team.status !== "WITHDRAWN";

  useEffect(() => {
    const controller = new AbortController();
    listTeamResearchProjects(team.teamId, controller.signal).then(
      (page) => {
        if (controller.signal.aborted) return;
        setProjects(page.data);
        setHasFailed(false);
      },
      () => {
        if (!controller.signal.aborted) setHasFailed(true);
      },
    );
    return () => controller.abort();
  }, [team.teamId]);

  if (projects.length === 0 && !canDevelop) return null;
  return (
    <Panel id="team-research" title="Đề tài NCKH">
      {projects.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {projects.map((project) => (
            <li key={project.id} className="flex min-w-0 flex-col items-start gap-1">
              <Link href={{ pathname: `/research/${project.id}` }} className={LINK_CLASS}>
                {project.title}
              </Link>
              <ResearchBadge project={project} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">
          {hasFailed
            ? "Chưa tải được đề tài liên kết. Tải lại trang để xem."
            : "Tiếp tục nghiên cứu ý tưởng của đội dưới dạng đề tài NCKH."}
        </p>
      )}
      {canDevelop && (
        <Button variant="secondary" className="self-start" onClick={() => setOpen(true)}>
          Phát triển thành đề tài
        </Button>
      )}
      {open && <DraftForm team={team} onClose={() => setOpen(false)} />}
    </Panel>
  );
}

function DraftForm({ team, onClose }: { readonly team: LinkedTeam; readonly onClose: () => void }) {
  const id = useId();
  const router = useRouter();
  const [summary, setSummary] = useState("");
  const [isTried, setIsTried] = useState(false);
  const { pending, problem, run } = useAction(ignoreStale);
  const needsSummary = !team.projectSummary?.trim();
  const isMissing = needsSummary && summary.trim() === "";

  async function create() {
    setIsTried(true);
    if (isMissing) return;
    await run(async () => {
      const { projectId } = await createResearchDraftFromTeam(
        team.teamId,
        needsSummary ? summary.trim() : null,
      );
      router.push(`/research/${projectId}`);
    });
  }

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      onConfirm={() => void create()}
      loading={pending}
      title="Phát triển thành đề tài"
      description="Đề tài mới chỉ nhận tên và tóm tắt của đội. Bạn là chủ nhiệm và mời lại từng cộng sự. Bài nộp, điểm và nhận xét của đội vẫn chỉ người của đội xem được. Nếu đội đã có đề tài, đề tài đó sẽ được mở."
      confirmLabel="Tạo đề tài"
    >
      <div className="flex min-w-0 flex-col gap-3">
        <ProblemAlert problem={problem} inDialog />
        {needsSummary && (
          <ReasonField
            id={id}
            label="Tóm tắt dự án"
            placeholder="Vấn đề, giải pháp và ai được lợi"
            value={summary}
            maxLength={RESEARCH_TEXT_MAX_LENGTH}
            error={
              isTried && isMissing
                ? "Nhập tóm tắt dự án để tạo đề tài."
                : (problem?.fields.projectSummary ?? null)
            }
            onChange={setSummary}
          />
        )}
      </div>
    </ConfirmDialog>
  );
}
