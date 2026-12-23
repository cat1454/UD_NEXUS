"use client";
// Phát triển đề tài đã nghiệm thu đạt thành dự án thi (SC-47, R09, QT16, QT17, T-163).
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";

import { Button, ConfirmDialog } from "@/components/ui";
import { createCompetitionDraft } from "@/lib/research/api-client";
import { listOpenCompetitions, type CompetitionItem } from "@/lib/teams/api-client";

import { ProblemAlert, SELECT_CLASS, useAction } from "./parts";

const ignoreStale = () => undefined;

export function CompetitionDraftDialog({ projectId }: { readonly projectId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" className="self-start" onClick={() => setOpen(true)}>
        Phát triển thành dự án thi
      </Button>
      {open && <DraftForm projectId={projectId} onClose={() => setOpen(false)} />}
    </>
  );
}

function DraftForm({
  projectId,
  onClose,
}: {
  readonly projectId: string;
  readonly onClose: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const [competitions, setCompetitions] = useState<readonly CompetitionItem[] | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [competitionId, setCompetitionId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { pending, problem, run } = useAction(ignoreStale);

  useEffect(() => {
    const controller = new AbortController();
    listOpenCompetitions({ signal: controller.signal }).then(
      (page) => {
        if (!controller.signal.aborted) setCompetitions(page.data);
      },
      () => {
        if (!controller.signal.aborted) setHasFailed(true);
      },
    );
    return () => controller.abort();
  }, []);

  async function create() {
    if (competitionId === "") {
      setError("Chọn cuộc thi để tạo đội.");
      return;
    }
    await run(async () => {
      const { teamId } = await createCompetitionDraft(projectId, competitionId);
      router.push(`/teams/${teamId}`);
    });
  }

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      onConfirm={() => void create()}
      loading={pending}
      title="Phát triển thành dự án thi"
      description="Đội mới chỉ nhận tên và tóm tắt của đề tài. Bạn là Trưởng nhóm và mời lại từng thành viên. Báo cáo và nhận xét nghiệm thu vẫn chỉ người của đề tài xem được."
      confirmLabel="Tạo đội thi"
    >
      <div className="flex min-w-0 flex-col gap-3">
        <ProblemAlert problem={problem} inDialog />
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={id} className="font-medium text-text">
            Cuộc thi đang nhận đăng ký
          </label>
          <select
            id={id}
            value={competitionId}
            aria-invalid={error !== null || undefined}
            aria-describedby={`${id}-status`}
            onChange={(event) => {
              setCompetitionId(event.target.value);
              setError(null);
            }}
            className={SELECT_CLASS}
          >
            <option value="">Chọn cuộc thi</option>
            {competitions?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
          <p
            id={`${id}-status`}
            aria-live="polite"
            className={error !== null || hasFailed ? "text-sm text-danger" : "text-sm text-muted"}
          >
            {error ??
              (hasFailed
                ? "Không tải được cuộc thi. Đóng hộp thoại rồi mở lại."
                : competitions === null
                  ? "Đang tải cuộc thi…"
                  : competitions.length === 0
                    ? "Chưa có cuộc thi nào đang nhận đăng ký."
                    : "Nếu đề tài đã có đội ở cuộc thi này, đội đó sẽ được mở.")}
          </p>
        </div>
      </div>
    </ConfirmDialog>
  );
}
