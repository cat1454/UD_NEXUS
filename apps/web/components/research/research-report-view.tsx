"use client";
// Trang báo cáo tổng kết và nghiệm thu (SC-46, T-164).
import { useState } from "react";

import { availableAction } from "@/lib/research/view-model";

import { DecisionPanel } from "./decision-panel";
import { Notice, Panel, ProjectHeader, ProjectLoader, useProject } from "./parts";
import { ReportPanel } from "./report-panel";

export function ResearchReportView({ projectId }: { readonly projectId: string }) {
  const state = useProject(projectId);
  const [notice, setNotice] = useState<string | null>(null);
  function handleChanged(message: string) {
    setNotice(message);
    state.reload();
  }
  return (
    <ProjectLoader state={state}>
      {(project) => (
        <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-6">
          <ProjectHeader
            project={project}
            back={{ href: `/research/${project.id}`, label: "Hồ sơ đề tài" }}
          />
          {notice !== null && <Notice>{notice}</Notice>}
          <Panel id="research-report" title="Báo cáo tổng kết">
            <ReportPanel project={project} onChanged={handleChanged} onStale={state.reload} />
          </Panel>
          {availableAction(project) === "ACCEPTANCE" && (
            <Panel id="research-acceptance" title="Nghiệm thu đề tài">
              <DecisionPanel project={project} onChanged={handleChanged} onStale={state.reload} />
            </Panel>
          )}
        </div>
      )}
    </ProjectLoader>
  );
}
