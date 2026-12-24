"use client";
// Hộp thoại quản lý đơn vị của Quản trị ĐHĐN (SC-36, ADR-55): cấp đơn vị, mời Chủ trì, tạm dừng và mở lại.
import { UNIT_SUSPENSION_REASON_MAX_LENGTH } from "@ud-nexus/core/organizer";
import { useId, useState, type FormEvent, type ReactNode } from "react";

import { SelectField } from "@/components/organizer/select-field";
import { formatUniversityOption } from "@/components/organizer/unit-labels";
import { Button, Dialog, ErrorAlert, TextField } from "@/components/ui";
import { grantUnitSchema, unitLeadSchema } from "@/lib/admin/schemas";
import { requestPortalJson, type ApiProblem } from "@/lib/portal/api-client";

import { REASON_REQUIRED_HINT, suspensionCopy } from "./admin-units-model";
import { ReasonField } from "./reason-field";
import type { UniversitySummary } from "./university-filter";

const UNITS_URL = "/api/v1/admin/organizer-units";

type FieldErrors = Readonly<Record<string, string>>;

interface SafeParseIssue {
  readonly path: readonly PropertyKey[];
  readonly message: string;
}

function toFieldErrors(issues: readonly SafeParseIssue[]): FieldErrors {
  return Object.fromEntries(
    [...issues].reverse().map(({ path, message }) => [String(path[0] ?? "form"), message]),
  );
}

/** Bỏ lỗi của các ô vừa sửa, để ô đã nhập lại không còn báo đỏ. */
function withoutErrors(errors: FieldErrors, patch: object): FieldErrors {
  return Object.fromEntries(Object.entries(errors).filter(([field]) => !(field in patch)));
}

/** Gửi một yêu cầu; giữ hộp thoại mở và hiện lỗi khi máy chủ từ chối. */
function useSubmit(onDone: () => void) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<ApiProblem | null>(null);
  async function submit(url: string, method: "POST" | "PUT", body: unknown): Promise<void> {
    setSaving(true);
    setProblem(null);
    const result = await requestPortalJson<unknown>(url, { method, body });
    setSaving(false);
    if (result.ok) onDone();
    else setProblem(result.problem);
  }
  return { saving, problem, submit };
}

interface FormDialogProps {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly pendingLabel: string;
  readonly variant?: "primary" | "danger";
  readonly disabledReason?: string;
  readonly saving: boolean;
  readonly problem: ApiProblem | null;
  readonly onClose: () => void;
  readonly onSubmit: () => void;
  readonly children: ReactNode;
}

function FormDialog({
  title,
  description,
  confirmLabel,
  pendingLabel,
  variant = "primary",
  disabledReason,
  saving,
  problem,
  onClose,
  onSubmit,
  children,
}: FormDialogProps) {
  const formId = useId();
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saving && disabledReason === undefined) onSubmit();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      closeDisabled={saving}
      showCloseButton={false}
      className="max-w-lg"
      title={title}
      description={description}
      footer={
        <>
          <Button
            variant="secondary"
            disabledReason={saving ? "Đang lưu" : undefined}
            onClick={onClose}
          >
            Hủy
          </Button>
          <Button
            type="submit"
            form={formId}
            variant={variant}
            loading={saving}
            disabledReason={saving ? undefined : disabledReason}
          >
            {saving ? pendingLabel : confirmLabel}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate className="flex flex-col gap-4" onSubmit={handleSubmit}>
        {problem && (
          <ErrorAlert
            message={problem.message}
            hint={problem.hint}
            correlationId={problem.correlationId}
          />
        )}
        {children}
      </form>
    </Dialog>
  );
}

interface LeadValues {
  readonly leadName: string;
  readonly leadEmail: string;
}

function LeadFields({
  values,
  errors,
  onChange,
}: {
  readonly values: LeadValues;
  readonly errors: FieldErrors;
  readonly onChange: (patch: Partial<LeadValues>) => void;
}) {
  return (
    <>
      <TextField
        label="Họ tên người phụ trách"
        required
        value={values.leadName}
        onChange={(event) => onChange({ leadName: event.target.value })}
        error={errors.leadName}
        autoComplete="off"
      />
      <TextField
        label="Email người phụ trách"
        type="email"
        required
        value={values.leadEmail}
        onChange={(event) => onChange({ leadEmail: event.target.value })}
        error={errors.leadEmail}
        hint="Người này đăng nhập đúng email rồi nhận lời mời để thành Chủ trì."
        autoComplete="off"
      />
    </>
  );
}

const GRANT_TYPES = [
  { value: "EQUIVALENT_UNIT", label: "Ban / Đơn vị tương đương" },
  { value: "YOUTH_UNION", label: "Đoàn Thanh niên Đại học Đà Nẵng" },
  { value: "STUDENT_ASSOCIATION", label: "Hội Sinh viên Đại học Đà Nẵng" },
] as const;

const EMPTY_GRANT = {
  unitType: "EQUIVALENT_UNIT",
  universityId: "",
  name: "",
  leadName: "",
  leadEmail: "",
};

export function GrantUnitDialog({
  universities,
  onClose,
  onGranted,
}: {
  readonly universities: readonly UniversitySummary[];
  readonly onClose: () => void;
  readonly onGranted: (message: string) => void;
}) {
  const selectId = useId();
  const [form, setForm] = useState(EMPTY_GRANT);
  const [errors, setErrors] = useState<FieldErrors>({});
  const { saving, problem, submit } = useSubmit(() =>
    onGranted(`Đã cấp ${form.name.trim()}. Lời mời Chủ trì đang gửi tới ${form.leadEmail.trim()}.`),
  );
  function change(patch: Partial<typeof EMPTY_GRANT>) {
    setForm((current) => ({ ...current, ...patch }));
    setErrors((current) => withoutErrors(current, patch));
  }

  function handleSubmit() {
    const parsed = grantUnitSchema.safeParse({ ...form, universityId: form.universityId || null });
    setErrors(parsed.success ? {} : toFieldErrors(parsed.error.issues));
    if (parsed.success) void submit(UNITS_URL, "POST", parsed.data);
  }

  return (
    <FormDialog
      title="Cấp đơn vị"
      description="Đơn vị hoạt động ngay, không qua đăng ký và duyệt."
      confirmLabel="Cấp đơn vị"
      pendingLabel="Đang cấp…"
      saving={saving}
      problem={problem}
      onClose={onClose}
      onSubmit={handleSubmit}
    >
      <SelectField
        id={`${selectId}-type`}
        label="Loại đơn vị"
        required
        value={form.unitType}
        onChange={(unitType) => change({ unitType, universityId: "" })}
        error={errors.unitType}
      >
        {GRANT_TYPES.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      {form.unitType === "EQUIVALENT_UNIT" && (
        <SelectField
          id={`${selectId}-university`}
          label="Thuộc"
          value={form.universityId}
          onChange={(universityId) => change({ universityId })}
          error={errors.universityId}
        >
          <option value="">Đại học Đà Nẵng</option>
          {universities.map((university) => (
            <option key={university.id} value={university.id}>
              {formatUniversityOption(university)}
            </option>
          ))}
        </SelectField>
      )}
      <TextField
        label="Tên đơn vị"
        required
        value={form.name}
        onChange={(event) => change({ name: event.target.value })}
        error={errors.name}
        placeholder="Ví dụ: Ban Công tác học sinh sinh viên"
        autoComplete="off"
      />
      <LeadFields values={form} errors={errors} onChange={change} />
    </FormDialog>
  );
}

interface UnitRef {
  readonly id: string;
  readonly name: string;
}

export function InviteLeadDialog({
  unit,
  onClose,
  onInvited,
}: {
  readonly unit: UnitRef & { readonly contactName: string; readonly contactEmail: string };
  readonly onClose: () => void;
  readonly onInvited: (message: string) => void;
}) {
  const [form, setForm] = useState<LeadValues>({
    leadName: unit.contactName,
    leadEmail: unit.contactEmail,
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const { saving, problem, submit } = useSubmit(() =>
    onInvited(`Đang gửi lời mời Chủ trì của ${unit.name} tới ${form.leadEmail.trim()}.`),
  );

  function handleSubmit() {
    const parsed = unitLeadSchema.safeParse(form);
    setErrors(parsed.success ? {} : toFieldErrors(parsed.error.issues));
    if (parsed.success) void submit(`${UNITS_URL}/${unit.id}/lead-invitation`, "POST", parsed.data);
  }

  return (
    <FormDialog
      title={`Mời Chủ trì cho ${unit.name}`}
      description="Giữ email cũ để gửi lại, hoặc sửa để mời người khác. Lời mời trước đó hết hiệu lực."
      confirmLabel="Gửi lời mời"
      pendingLabel="Đang gửi…"
      saving={saving}
      problem={problem}
      onClose={onClose}
      onSubmit={handleSubmit}
    >
      <LeadFields
        values={form}
        errors={errors}
        onChange={(patch) => {
          setForm((current) => ({ ...current, ...patch }));
          setErrors((current) => withoutErrors(current, patch));
        }}
      />
    </FormDialog>
  );
}

export function SuspensionDialog({
  unit,
  onClose,
  onSaved,
}: {
  readonly unit: UnitRef & { readonly suspendedAt: string | null };
  readonly onClose: () => void;
  readonly onSaved: (message: string) => void;
}) {
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const isSuspending = unit.suspendedAt === null;
  const copy = suspensionCopy(isSuspending, unit.name);
  const { saving, problem, submit } = useSubmit(() => onSaved(copy.done));

  return (
    <FormDialog
      title={copy.title}
      description={copy.consequence}
      confirmLabel={copy.confirmLabel}
      pendingLabel={copy.pendingLabel}
      variant={copy.variant}
      disabledReason={reason.trim() === "" ? REASON_REQUIRED_HINT : undefined}
      saving={saving}
      problem={problem}
      onClose={onClose}
      onSubmit={() =>
        void submit(`${UNITS_URL}/${unit.id}/suspension`, "PUT", {
          suspended: isSuspending,
          reason: reason.trim(),
        })
      }
    >
      <ReasonField
        id={reasonId}
        label={copy.reasonLabel}
        value={reason}
        onChange={setReason}
        placeholder={copy.placeholder}
        error={null}
        maxLength={UNIT_SUSPENSION_REASON_MAX_LENGTH}
        disabled={saving}
      />
    </FormDialog>
  );
}
