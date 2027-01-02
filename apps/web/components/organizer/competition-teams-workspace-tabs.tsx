"use client";

import Link from "next/link";
import { useId, useRef, type KeyboardEvent } from "react";

import {
  CompetitionTeamsVerificationView,
  type CompetitionTeamsVerificationViewProps,
} from "@/components/organizer/competition-teams-verification-view";
import { TeamMonitorWorkspace } from "@/components/organizer/team-monitor-workspace";
import { StatusBadge } from "@/components/ui";
import { choiceParam, parseChoiceParam, replaceUrlParams } from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

type TeamsTab = "verification" | "monitoring";

const TABS: readonly TeamsTab[] = ["verification", "monitoring"];

export function CompetitionTeamsWorkspaceTabs(props: CompetitionTeamsVerificationViewProps) {
  const param = useUrlParams();
  const activeTab = parseChoiceParam(param("tab"), TABS, "verification");
  const id = useId();
  const verificationRef = useRef<HTMLButtonElement>(null);
  const monitoringRef = useRef<HTMLButtonElement>(null);
  const verificationTabId = `${id}-verification-tab`;
  const monitoringTabId = `${id}-monitoring-tab`;
  const panelId = `${id}-panel`;

  function selectTab(tab: TeamsTab) {
    if (tab === activeTab) return;
    // Hai tab dùng chung tên tham số nên chuyển tab thì bỏ bộ lọc của tab cũ.
    replaceUrlParams({
      tab: choiceParam(tab, "verification"),
      group: "",
      round: "",
      q: "",
      sort: "",
      page: "",
    });
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, tab: TeamsTab) {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    )
      return;
    event.preventDefault();
    const nextTab =
      event.key === "Home"
        ? "verification"
        : event.key === "End"
          ? "monitoring"
          : tab === "verification"
            ? "monitoring"
            : "verification";
    selectTab(nextTab);
    (nextTab === "verification" ? verificationRef : monitoringRef).current?.focus();
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Link
          href="/organizer"
          className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          <span aria-hidden="true">←</span>
          Quay lại không gian Ban tổ chức
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold text-text">{props.competitionTitle}</h1>
            <p className="text-sm text-muted">Đơn vị tổ chức: {props.organizerUnitName}</p>
          </div>
          <StatusBadge status={props.competitionStatus} />
        </div>
      </div>
      <div
        role="tablist"
        aria-label="Quản lý đội thi"
        className="flex flex-wrap gap-2 border-b border-border"
      >
        <button
          id={verificationTabId}
          ref={verificationRef}
          type="button"
          role="tab"
          aria-selected={activeTab === "verification"}
          aria-controls={panelId}
          tabIndex={activeTab === "verification" ? 0 : -1}
          className="min-h-touch border-b-2 border-transparent px-4 font-medium text-text aria-selected:border-primary aria-selected:text-primary"
          onClick={() => selectTab("verification")}
          onKeyDown={(event) => handleTabKeyDown(event, "verification")}
        >
          Xác minh sinh viên
        </button>
        <button
          id={monitoringTabId}
          ref={monitoringRef}
          type="button"
          role="tab"
          aria-selected={activeTab === "monitoring"}
          aria-controls={panelId}
          tabIndex={activeTab === "monitoring" ? 0 : -1}
          className="min-h-touch border-b-2 border-transparent px-4 font-medium text-text aria-selected:border-primary aria-selected:text-primary"
          onClick={() => selectTab("monitoring")}
          onKeyDown={(event) => handleTabKeyDown(event, "monitoring")}
        >
          Giám sát đội
        </button>
      </div>
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={activeTab === "verification" ? verificationTabId : monitoringTabId}
        tabIndex={0}
      >
        {activeTab === "verification" ? (
          <CompetitionTeamsVerificationView {...props} />
        ) : (
          <TeamMonitorWorkspace competitionId={props.competitionId} />
        )}
      </div>
    </div>
  );
}
