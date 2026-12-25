"use client";
// Chủ nhiệm soạn, lưu và gửi thuyết minh khi đề tài còn là bản nháp (SC-43, R01, R03, T-164).
import { RESEARCH_TEXT_MAX_LENGTH, RESEARCH_TITLE_MAX_LENGTH } from "@ud-nexus/core/research";
import { useState, type FormEvent } from "react";

import { ReasonField } from "@/components/admin/reason-field";
import {
  Button,
  ConfirmDialog,
  TextField,
  UnsavedChangesGuard,
  useFocusInvalid,
} from "@/components/ui";
import {
  searchResearchAdvisors,
  searchResearchUnits,
  submitResearchProject,
  updateResearchProject,
  type ProposalInput,
  type ResearchProjectDetail,
} from "@/lib/research/api-client";
import { missingProposalFields, toProposal } from "@/lib/research/view-model";

import { LookupField, type LookupOption } from "./lookup-field";
import { ProblemAlert, useAction } from "./parts";

const TEXT_FIELDS = [
  ["summary", "Tóm tắt", "Vấn đề, giải pháp và ai được lợi"],
  ["question", "Câu hỏi nghiên cứu", "Đề tài trả lời câu hỏi nào?"],
  ["objective", "Mục tiêu", "Kết quả cần đạt, đo được"],
  ["method", "Phương pháp", "Cách thu thập và đánh giá dữ liệu"],
] as const;

const ADVISOR_CAPACITY_TEXT = {
  FULL: "Giảng viên này đang hướng dẫn đủ số đề tài nên chưa xác nhận thêm được. Trao đổi trước với giảng viên hoặc chọn người khác.",
  CROWDED:
    "Giảng viên này đã nhận nhiều sinh viên hơn số suất hướng dẫn còn lại. Hỏi giảng viên trước khi gửi thuyết minh.",
} as const;

const searchAdvisors = async (term: string, signal: AbortSignal): Promise<LookupOption[]> =>
  (await searchResearchAdvisors(term, signal)).data.map((row) => ({
    id: row.userId,
    name: row.displayName,
  }));

const searchUnits = async (term: string, signal: AbortSignal): Promise<LookupOption[]> =>
  (await searchResearchUnits(term, signal)).data.map((row) => ({ id: row.unitId, name: row.name }));

interface ProposalFormProps {
  readonly project: ResearchProjectDetail;
  readonly onChanged: (notice: string) => void;
  readonly onStale: () => void;
}

export function ProposalForm({ project, onChanged, onStale }: ProposalFormProps) {
  const [draft, setDraft] = useState<ProposalInput>(() => toProposal(project));
  const [names, setNames] = useState({
    advisor: project.advisor?.displayName ?? "",
    unit: project.unit?.name ?? "",
  });
  const [confirming, setConfirming] = useState(false);
  const { pending, problem, run } = useAction(onStale);
  const { formRef, focusInvalid } = useFocusInvalid();

  const saved = toProposal(project);
  // Bản vừa lưu: hồ sơ mới chưa tải về kịp thì vẫn không coi là còn nội dung chưa lưu.
  const [justSaved, setJustSaved] = useState("");
  const isDirty = ![JSON.stringify(saved), justSaved].includes(JSON.stringify(draft));
  const missing = missingProposalFields(draft);
  const pendingInvites = project.members.filter((member) => member.status === "PENDING").length;
  const change = (patch: Partial<ProposalInput>) =>
    setDraft((current) => ({ ...current, ...patch }));

  async function save(event: FormEvent) {
    event.preventDefault();
    if (await run(() => updateResearchProject(project.id, draft))) {
      setJustSaved(JSON.stringify(draft));
      onChanged("Đã lưu bản nháp.");
    } else focusInvalid();
  }

  async function submit() {
    const isSent = await run(async () => {
      if (isDirty) await updateResearchProject(project.id, draft);
      await submitResearchProject(project.id);
    });
    setConfirming(false);
    if (isSent) onChanged("Đã gửi thuyết minh cho giảng viên hướng dẫn.");
    else focusInvalid();
  }

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(event) => void save(event)}
      className="flex min-w-0 flex-col gap-5"
    >
      <ProblemAlert problem={problem} />
      <TextField
        label="Tên đề tài"
        required
        maxLength={RESEARCH_TITLE_MAX_LENGTH}
        value={draft.title}
        error={problem?.fields.title}
        onChange={(event) => change({ title: event.target.value })}
      />
      {TEXT_FIELDS.map(([key, label, placeholder]) => (
        <ReasonField
          key={key}
          id={`proposal-${key}`}
          label={label}
          placeholder={placeholder}
          value={draft[key] ?? ""}
          maxLength={RESEARCH_TEXT_MAX_LENGTH}
          error={problem?.fields[key] ?? null}
          onChange={(value) => change({ [key]: value })}
        />
      ))}
      <LookupField
        label="Giảng viên hướng dẫn"
        hint="Tìm theo tên giảng viên."
        emptyText="Không có giảng viên khớp tên này."
        search={searchAdvisors}
        value={draft.advisorId === null ? null : { id: draft.advisorId, name: names.advisor }}
        error={problem?.fields.advisorId}
        onChange={(option) => {
          change({ advisorId: option.id });
          setNames((current) => ({ ...current, advisor: option.name }));
        }}
      />
      {project.advisorCapacity !== null && draft.advisorId === project.advisor?.userId && (
        <p className="text-sm text-text">{ADVISOR_CAPACITY_TEXT[project.advisorCapacity]}</p>
      )}
      <LookupField
        label="Đơn vị chủ trì"
        hint="Tìm theo tên khoa, trường, đoàn thể hoặc câu lạc bộ đã được duyệt."
        emptyText="Không có đơn vị đã duyệt khớp tên này."
        search={searchUnits}
        value={draft.unitId === null ? null : { id: draft.unitId, name: names.unit }}
        error={problem?.fields.unitId}
        onChange={(option) => {
          change({ unitId: option.id });
          setNames((current) => ({ ...current, unit: option.name }));
        }}
      />
      {missing.length > 0 && (
        <p className="text-sm text-muted">
          Để gửi giảng viên hướng dẫn, cần điền thêm: {missing.join(", ")}.
        </p>
      )}
      <div className="flex flex-wrap items-start gap-3">
        <Button
          loading={pending}
          disabledReason={missing.length > 0 ? "Thuyết minh chưa đủ mục." : undefined}
          onClick={() => setConfirming(true)}
        >
          Gửi cho giảng viên hướng dẫn
        </Button>
        <Button type="submit" variant="secondary" loading={pending}>
          Lưu bản nháp
        </Button>
      </div>
      <UnsavedChangesGuard when={isDirty} />
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => void submit()}
        loading={pending}
        title="Gửi thuyết minh cho giảng viên hướng dẫn?"
        description={[
          `Bạn không sửa được thuyết minh khi ${names.advisor} đang xem xét.`,
          pendingInvites > 0
            ? `${pendingInvites} lời mời cộng sự chưa trả lời sẽ hết hiệu lực.`
            : "",
        ]
          .join(" ")
          .trim()}
        confirmLabel="Gửi thuyết minh"
      />
    </form>
  );
}
