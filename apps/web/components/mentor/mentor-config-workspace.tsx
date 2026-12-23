"use client";
// Cấu hình cố vấn chuyên môn (SC-27, B06): bật cố vấn theo vòng, mời, thu hồi và rút Cố vấn.
import Link from "next/link";
import { useEffect, useState } from "react";

import { Button, ErrorAlert, Icon, LoadingSkeleton, NotFoundState } from "@/components/ui";
import { getOrganizerCompetition, type OrganizerCompetitionDetail } from "@/lib/judging/api-client";
import {
  listCompetitionMentors,
  type CompetitionMentorItem,
} from "@/lib/mentoring/organizer-client";
import { isClientApiError } from "@/lib/teams/api-client";
import { applicationProblem, type ApplicationProblem } from "@/lib/teams/application-model";

import { MentorInviteForm } from "./mentor-invite-form";
import { MentorList } from "./mentor-list";
import { RoundMentoringForm } from "./round-mentoring-form";

interface LoadedData {
  readonly competition: OrganizerCompetitionDetail;
  readonly mentors: readonly CompetitionMentorItem[];
}

type LoadState =
  | { readonly status: "loading" }
  | { readonly status: "notFound" }
  | { readonly status: "error"; readonly problem: ApplicationProblem }
  | { readonly status: "ready"; readonly data: LoadedData };

export function MentorConfigWorkspace({ competitionId }: { readonly competitionId: string }) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      getOrganizerCompetition(competitionId),
      listCompetitionMentors(competitionId),
    ]).then(
      ([competition, mentors]) => {
        if (!cancelled) setState({ status: "ready", data: { competition, mentors } });
      },
      (error: unknown) => {
        if (cancelled) return;
        const isMissing = isClientApiError(error) && [403, 404].includes(error.statusCode);
        setState(
          isMissing
            ? { status: "notFound" }
            : {
                status: "error",
                problem: applicationProblem(error, "Không tải được cấu hình cố vấn."),
              },
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [competitionId, reloadKey]);

  function reload(message: string | null = null) {
    setNotice(message);
    setReloadKey((key) => key + 1);
  }

  if (state.status === "loading") return <LoadingSkeleton variant="card" />;
  if (state.status === "notFound") {
    return (
      <NotFoundState
        title="Không tìm thấy cuộc thi"
        description="Cuộc thi không tồn tại hoặc bạn không thuộc Ban tổ chức của cuộc thi này."
        backHref="/organizer"
        backLabel="Quay về Ban tổ chức"
      />
    );
  }
  if (state.status === "error") {
    return (
      <ErrorAlert
        message={state.problem.message}
        hint={state.problem.hint}
        onRetry={() => {
          setState({ status: "loading" });
          reload();
        }}
      />
    );
  }

  const { competition, mentors } = state.data;
  const hasMentoringRound = competition.rounds.some((round) => round.mentoringEnabled);
  const hasMentor = mentors.some((mentor) => mentor.invitationStatus === "ACCEPTED");

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className="flex flex-col gap-2">
        <Link
          href={`/organizer/competitions/${competitionId}`}
          className="w-fit text-sm font-medium text-primary hover:underline"
        >
          ← {competition.title}
        </Link>
        <h1 className="text-2xl font-semibold text-text">Cố vấn chuyên môn</h1>
        <p className="max-w-prose text-pretty text-muted">
          Bật cố vấn cho vòng thi và mời Cố vấn. Cố vấn nhận lời rồi tự mở khung giờ, đội đặt lịch
          trong Không gian đội.
        </p>
      </header>

      {notice !== null && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-md bg-success-subtle px-4 py-3 text-success"
        >
          <Icon name="check" className="mt-1" />
          <span>{notice}</span>
        </p>
      )}
      {hasMentoringRound && !hasMentor && (
        <p className="flex items-start gap-2 rounded-md bg-warning-subtle px-4 py-3 text-warning">
          <Icon name="alert" className="mt-1" />
          <span>Đã bật cố vấn nhưng chưa có Cố vấn nào nhận lời, nên đội chưa đặt được lịch.</span>
        </p>
      )}

      <section
        aria-labelledby="mentoring-rounds-heading"
        className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
      >
        <h2 id="mentoring-rounds-heading" className="text-xl text-text">
          Cố vấn theo vòng
        </h2>
        {competition.rounds.length === 0 ? (
          <p className="text-muted">Cuộc thi chưa có vòng nào. Hãy tạo vòng thi trước.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {competition.rounds.map((round) => (
              <li key={round.id} className="py-4 first:pt-0 last:pb-0">
                <RoundMentoringForm
                  key={`${round.id}-${round.mentorSessionsPerTeam ?? "off"}`}
                  round={round}
                  onSaved={reload}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-labelledby="mentors-heading"
        className="flex flex-col gap-5 rounded-lg border border-border bg-surface p-5 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="mentors-heading" className="text-xl text-text">
            Danh sách Cố vấn
          </h2>
          <Button size="sm" variant="secondary" onClick={() => reload()}>
            Làm mới
          </Button>
        </div>
        <MentorInviteForm competitionId={competitionId} onInvited={reload} />
        <MentorList competitionId={competitionId} mentors={mentors} onRevoked={reload} />
      </section>
    </div>
  );
}
