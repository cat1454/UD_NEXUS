"use client";
// Danh sách đội đang tuyển thành viên (U05, T-425), dùng ở /teams/recruiting và khối trong SC-02.
import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";

import { DROP_AXIS_LABELS } from "@/components/drop/registration-model";
import { PaginationControls } from "@/components/portal/pagination-controls";
import { Button, EmptyState, ErrorAlert, LoadingSkeleton } from "@/components/ui";
import {
  isClientApiError,
  listOpenCompetitions,
  listUniversities,
  type CompetitionItem,
  type UniversityItem,
} from "@/lib/teams/api-client";
import {
  EMPTY_RECRUITMENT_FILTERS,
  listTeamRecruitments,
  type RecruitingTeam,
  type RecruitmentFilters,
  type RecruitmentListPage,
} from "@/lib/teams/recruitment-client";
import { cx } from "@/components/ui/cx";
import { formatVietnamDateTime } from "@/lib/teams/view-models";
import { listMyApplications } from "@/lib/teams/application-client";
import { blockingStatus, type BlockingApplication } from "@/lib/teams/application-model";
import {
  pageParam,
  parseChoiceParam,
  parseIdParam,
  parsePageParam,
  replaceUrlParams,
} from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import { ApplyToTeam, type ApplyState } from "./apply-to-team";

const SELECT_CLASS =
  "min-h-touch w-full rounded-md border border-border-control bg-surface px-3 text-base text-text focus:border-primary";
/** Đủ để nhận ra các đơn gần đây; đơn cũ hơn thì API-188 vẫn kiểm lại khi gửi. */
const MY_APPLICATIONS_SIZE = 100;
const MIN_SLOT_OPTIONS = [2, 3, 4] as const;
const MIN_SLOT_VALUES: readonly string[] = ["", ...MIN_SLOT_OPTIONS.map(String)];
const AXIS_VALUES: readonly string[] = ["", ...Object.keys(DROP_AXIS_LABELS)];

export interface RecruitingTeamsProps {
  /** Cuộc thi người xem đã có đội, nên không gửi thêm đơn. */
  readonly joinedCompetitionIds?: readonly string[];
  /** Có giá trị thì chỉ hiện đội của cuộc thi này và ẩn bộ lọc cuộc thi. */
  readonly competitionId?: string;
  readonly headingLevel?: 2 | 3;
  readonly pageSize?: number;
}

interface LoadState {
  readonly page: RecruitmentListPage | null;
  readonly error: { readonly message: string; readonly hint?: string } | null;
}

const NO_COMPETITIONS: readonly string[] = [];

export function RecruitingTeams({
  joinedCompetitionIds = NO_COMPETITIONS,
  competitionId = "",
  headingLevel = 2,
  pageSize = 12,
}: RecruitingTeamsProps) {
  const param = useUrlParams();
  const urlCompetitionId = parseIdParam(param("competition"));
  const neededAxis = parseChoiceParam(param("axis"), AXIS_VALUES, "");
  const universityId = parseIdParam(param("university"));
  const minSlots = parseChoiceParam(param("slots"), MIN_SLOT_VALUES, "");
  const filters = useMemo<RecruitmentFilters>(
    () => ({
      competitionId: competitionId || urlCompetitionId,
      neededAxis,
      universityId,
      minSlots,
    }),
    [competitionId, urlCompetitionId, neededAxis, universityId, minSlots],
  );
  const page = parsePageParam(param("recruitPage"));
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LoadState>({ page: null, error: null });
  const [loading, setLoading] = useState(true);
  const [universities, setUniversities] = useState<readonly UniversityItem[]>([]);
  const [competitions, setCompetitions] = useState<readonly CompetitionItem[]>([]);
  const [myApplications, setMyApplications] = useState<readonly BlockingApplication[]>([]);
  const isFixed = competitionId !== "";

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    // Thiếu danh mục thì vẫn xem được danh sách, chỉ bớt lựa chọn lọc.
    listUniversities({ signal }).then(setUniversities, () => undefined);
    listMyApplications(1, MY_APPLICATIONS_SIZE, signal).then(
      (result) => setMyApplications(result.data),
      () => undefined,
    );
    if (!isFixed) {
      listOpenCompetitions({ signal }).then(
        (result) => setCompetitions(result.data),
        () => undefined,
      );
    }
    return () => controller.abort();
  }, [isFixed]);

  useEffect(() => {
    const controller = new AbortController();
    listTeamRecruitments(filters, page, pageSize, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        setState({ page: result, error: null });
        setLoading(false);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          page: null,
          error: isClientApiError(error)
            ? { message: error.message, hint: error.hint }
            : { message: "Không tải được danh sách đội đang tuyển." },
        });
        setLoading(false);
      },
    );
    return () => controller.abort();
  }, [filters, page, pageSize, attempt]);

  const changeFilter = useCallback((change: Partial<RecruitmentFilters>) => {
    setLoading(true);
    replaceUrlParams({
      ...(change.competitionId !== undefined && { competition: change.competitionId }),
      ...(change.neededAxis !== undefined && { axis: change.neededAxis }),
      ...(change.universityId !== undefined && { university: change.universityId }),
      ...(change.minSlots !== undefined && { slots: change.minSlots }),
      recruitPage: "",
    });
  }, []);

  const isFiltered = Object.entries(filters).some(
    ([key, value]) => value !== "" && !(isFixed && key === "competitionId"),
  );
  const applyState = (team: RecruitingTeam): ApplyState =>
    joinedCompetitionIds.includes(team.competition.id)
      ? "HAS_TEAM"
      : (blockingStatus(myApplications, team) ?? "OPEN");
  const rows = state.page?.data ?? [];

  return (
    <div
      className={cx(
        "grid min-w-0 grid-cols-1 gap-5",
        !isFixed && "lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start lg:gap-8",
      )}
    >
      <div
        role="group"
        aria-label="Lọc đội đang tuyển"
        className={
          isFixed
            ? "grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]"
            : "grid grid-cols-2 gap-3 lg:sticky lg:top-24 lg:grid-cols-1 lg:gap-5 lg:border-r lg:border-border lg:pr-6"
        }
      >
        {!isFixed && (
          <FilterSelect
            label="Cuộc thi"
            value={filters.competitionId}
            allLabel="Tất cả cuộc thi"
            onChange={(value) => changeFilter({ competitionId: value })}
          >
            {competitions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </FilterSelect>
        )}
        <FilterSelect
          label="Mảng đội cần"
          value={filters.neededAxis}
          allLabel="Tất cả mảng"
          onChange={(value) => changeFilter({ neededAxis: value })}
        >
          {Object.entries(DROP_AXIS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          label="Trường trong đội"
          value={filters.universityId}
          allLabel="Tất cả trường"
          onChange={(value) => changeFilter({ universityId: value })}
        >
          {universities.map((item) => (
            <option key={item.id} value={item.id}>
              {item.code} · {item.name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          label="Số chỗ cần tuyển"
          value={filters.minSlots}
          allLabel="Từ 1 chỗ"
          onChange={(value) => changeFilter({ minSlots: value })}
        >
          {MIN_SLOT_OPTIONS.map((count) => (
            <option key={count} value={count}>
              Từ {count} chỗ
            </option>
          ))}
        </FilterSelect>
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        {state.error !== null ? (
          <ErrorAlert
            message={state.error.message}
            hint={state.error.hint}
            onRetry={() => {
              setLoading(true);
              setAttempt((current) => current + 1);
            }}
          />
        ) : state.page === null ? (
          <LoadingSkeleton variant="card" count={3} label="Đang tải danh sách đội đang tuyển" />
        ) : rows.length === 0 ? (
          <EmptyState
            title={isFiltered ? "Không có đội khớp bộ lọc" : "Chưa có đội nào đang tuyển"}
            description={
              isFiltered
                ? "Thử bỏ bớt điều kiện lọc để xem thêm đội."
                : "Khi có đội đăng tin tuyển thành viên, tin sẽ hiện ở đây."
            }
            headingLevel={headingLevel}
            action={
              isFiltered ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => changeFilter(EMPTY_RECRUITMENT_FILTERS)}
                >
                  Xóa bộ lọc
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <p role="status" className="text-sm text-muted">
              <strong className="font-semibold text-text tabular-nums">
                {state.page.meta.total}
              </strong>{" "}
              đội đang tuyển{isFiltered ? " khớp bộ lọc" : ""}
            </p>
            <ul aria-busy={loading} className="grid gap-4 md:grid-cols-2">
              {rows.map((team) => (
                <RecruitingTeamCard
                  key={team.recruitmentId}
                  team={team}
                  headingLevel={headingLevel}
                  showCompetition={!isFixed}
                  action={
                    <ApplyToTeam
                      team={team}
                      state={applyState(team)}
                      onSubmitted={(application) =>
                        setMyApplications((current) => [application, ...current])
                      }
                    />
                  }
                />
              ))}
            </ul>
          </>
        )}

        {state.page !== null && (
          <PaginationControls
            meta={state.page.meta}
            ariaLabel="Phân trang đội đang tuyển"
            itemLabel="đội"
            loading={loading}
            onPageChange={(next) => {
              setLoading(true);
              replaceUrlParams({ recruitPage: pageParam(next) });
            }}
          />
        )}
      </div>
    </div>
  );
}

interface FilterSelectProps {
  readonly label: string;
  readonly value: string;
  readonly allLabel: string;
  readonly onChange: (value: string) => void;
  readonly children: ReactNode;
}

function FilterSelect({ label, value, allLabel, onChange, children }: FilterSelectProps) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={SELECT_CLASS}
      >
        <option value="">{allLabel}</option>
        {children}
      </select>
    </div>
  );
}

interface RecruitingTeamCardProps {
  readonly team: RecruitingTeam;
  readonly headingLevel: 2 | 3;
  readonly showCompetition: boolean;
  readonly action: ReactNode;
}

export function RecruitingTeamCard({
  team,
  headingLevel,
  showCompetition,
  action,
}: RecruitingTeamCardProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-surface p-4 sm:p-5">
      <div className="flex min-w-0 flex-col gap-1">
        <Heading className="text-lg font-semibold [overflow-wrap:anywhere] text-text">
          {team.teamName}
        </Heading>
        <p className="font-medium text-text">
          Cần {team.slots} người · {DROP_AXIS_LABELS[team.neededAxis] ?? team.neededAxis}
        </p>
        {showCompetition && (
          <Link
            href={{ pathname: `/competitions/${team.competition.slug}` }}
            className="inline-flex min-h-touch w-fit items-center text-sm text-primary underline underline-offset-4 md:min-h-target"
          >
            {team.competition.title}
          </Link>
        )}
      </div>
      <p className="text-sm break-words whitespace-pre-line text-text">{team.description}</p>
      <dl className="mt-auto grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-t border-border pt-3 text-sm">
        <Fact label="Đội hiện có">
          {team.memberCount}/{team.maxTeamSize} thành viên
        </Fact>
        <Fact label="Trường">{team.universities.map((item) => item.code).join(", ")}</Fact>
        <Fact label="Hạn nhận đơn">{formatVietnamDateTime(team.applyDeadline)}</Fact>
      </dl>
      {action}
    </li>
  );
}

function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium text-text tabular-nums">{children}</dd>
    </>
  );
}

/** Nêu khác biệt giữa hai cách tìm đồng đội để sinh viên không nhầm tin công khai là ẩn danh. */
export function RecruitmentVersusDropNote() {
  return (
    <p className="max-w-3xl text-sm text-muted">
      Tin tuyển là công khai: người đã đăng nhập đều thấy tên đội và trường của các thành viên. Muốn
      làm quen ẩn danh trước, hãy dùng{" "}
      <Link href={{ pathname: "/drop" }} className="text-primary underline underline-offset-4">
        Phiên ghép đội
      </Link>
      .
    </p>
  );
}
