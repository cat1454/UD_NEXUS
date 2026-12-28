"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { ConfirmDialog, UnsavedChangesGuard } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import {
  CONTACT_EMAIL_HINT,
  DEFAULT_PRIZE_STRUCTURE_TEMPLATE,
  buildTemplateRounds,
  competitionDraftFormSchema,
  defaultVietnamEveningDateTimeLocal,
  formatLocalDateTime,
  slugifyCompetitionTitle,
  stepIndexForField,
  toCompetitionPatchBody,
  type CompetitionRoundFormValue,
  type CompetitionTemplate,
} from "@/lib/organizer/competitions/schema";

interface FormValues {
  unitId: string;
  template: CompetitionTemplate;
  title: string;
  slug: string;
  field: string;
  registrationDeadline: string;
  teamSizeMin: string;
  teamSizeMax: string;
  minUniversities: string;
  contactEmail: string;
  prizeStructure: string;
  eligibilitySummary: string;
  rounds: CompetitionRoundFormValue[];
  rubric: { name: string; description: string; priority: string }[];
  dropPrompt: string;
  dropQuestions: string[];
  dropSchedule: { startsAt: string }[];
}

/** Câu lỗi của API kèm cách sửa (ví dụ chưa đồng ý xử lý dữ liệu); không đọc được thì dùng câu chung. */
async function unitLoadMessage(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as {
    message?: string;
    hint?: string;
  } | null;
  return (
    [body?.message, body?.hint].filter(Boolean).join(" ") ||
    "Không tải được danh sách đơn vị tổ chức."
  );
}

function createInitialValues(unitId: string): FormValues {
  const template: CompetitionTemplate = "HACKATHON_48H";
  return {
    unitId,
    template,
    title: "",
    slug: "",
    field: "",
    registrationDeadline: formatLocalDateTime(14),
    teamSizeMin: "3",
    teamSizeMax: "5",
    minUniversities: "1",
    contactEmail: "",
    prizeStructure: "",
    eligibilitySummary: "",
    rounds: buildTemplateRounds(template),
    rubric: [
      {
        name: "Tính khả thi",
        description: "Giải pháp có thể triển khai trong thực tế.",
        priority: "1",
      },
      {
        name: "Đổi mới sáng tạo",
        description: "Mức độ mới và khác biệt của ý tưởng.",
        priority: "2",
      },
      { name: "Tác động xã hội", description: "Giá trị mang lại cho cộng đồng.", priority: "3" },
    ],
    dropPrompt: "Làm sao giảm ùn tắc giờ tan học quanh các trường ở Đà Nẵng?",
    dropQuestions: [
      "Ai được lợi nhiều nhất từ giải pháp?",
      "Rủi ro lớn nhất là gì?",
      "Làm sao thử nghiệm trong 1 tuần?",
    ],
    dropSchedule: [{ startsAt: defaultVietnamEveningDateTimeLocal(15) }],
  };
}

type ScalarField =
  | "title"
  | "slug"
  | "field"
  | "registrationDeadline"
  | "contactEmail"
  | "teamSizeMin"
  | "teamSizeMax"
  | "minUniversities";
type UnitOption = {
  id: string;
  name: string;
  status: string;
  role?: string;
  suspendedAt?: string | null;
};

/** Chỉ Chủ trì của đơn vị đã duyệt, không bị tạm dừng, tạo được cuộc thi (API-83, ADR-44, ADR-55). */
function canCreateIn(unit: UnitOption): boolean {
  return unit.status === "APPROVED" && !unit.suspendedAt && unit.role !== "COLLABORATOR";
}

function cannotCreateText(units: readonly UnitOption[]): string {
  const approved = units.filter((unit) => unit.status === "APPROVED");
  if (approved.length === 0) return "Đơn vị cần được duyệt trước khi tạo cuộc thi.";
  return approved.some((unit) => unit.suspendedAt && unit.role !== "COLLABORATOR")
    ? "Đơn vị đang bị tạm dừng nên chưa tạo được cuộc thi."
    : "Bạn là Cộng tác viên. Chỉ Chủ trì đơn vị tạo được cuộc thi.";
}

const steps = ["Biểu mẫu", "Thông tin", "Vòng thi", "Tiêu chí chấm", "Phiên ghép đội", "Xem lại"];

export function CompetitionCreateForm({ units }: { units: readonly UnitOption[] }) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [availableUnits, setAvailableUnits] = useState<readonly UnitOption[]>(units);
  const [unitLoadError, setUnitLoadError] = useState("");
  const [existingCompetitions, setExistingCompetitions] = useState<
    readonly { id: string; title: string; status: string }[]
  >([]);
  const [competitionListError, setCompetitionListError] = useState("");
  const [values, setValues] = useState<FormValues>(() =>
    createInitialValues(units.find(canCreateIn)?.id ?? ""),
  );
  // Bản đã lưu gần nhất (hoặc lúc mới mở) để biết còn thay đổi nào chưa lưu.
  const [savedValues, setSavedValues] = useState(values);
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [roundsCustomized, setRoundsCustomized] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState<CompetitionTemplate | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [focusField, setFocusField] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [competitionId, setCompetitionId] = useState<string | null>(null);
  const [trialSessionId, setTrialSessionId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState<string | null>(null);
  const bannerPreviewRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (bannerPreviewRef.current !== null) {
        URL.revokeObjectURL(bannerPreviewRef.current);
      }
    };
  }, []);

  function selectBannerFile(file: File | null) {
    if (bannerPreviewRef.current !== null) {
      URL.revokeObjectURL(bannerPreviewRef.current);
      bannerPreviewRef.current = null;
    }
    if (file === null) {
      setBannerFile(null);
      setBannerPreviewUrl(null);
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    bannerPreviewRef.current = nextUrl;
    setBannerFile(file);
    setBannerPreviewUrl(nextUrl);
  }

  useEffect(() => {
    if (!document.title) {
      document.title = "Tạo cuộc thi · UD_NEXUS";
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/v1/organizer/units?page=1&size=50", { credentials: "same-origin" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await unitLoadMessage(response));
        return response.json() as Promise<{ data?: UnitOption[] }>;
      })
      .then((result) => {
        if (!active || !Array.isArray(result.data)) return;
        const nextUnits = result.data;
        setAvailableUnits(nextUnits);
        const firstApproved = nextUnits.find(canCreateIn)?.id ?? "";
        if (firstApproved) {
          const fillUnit = (current: FormValues) =>
            current.unitId ? current : { ...current, unitId: firstApproved };
          setValues(fillUnit);
          setSavedValues(fillUnit);
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setUnitLoadError(
            cause instanceof Error ? cause.message : "Không tải được danh sách đơn vị tổ chức.",
          );
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!values.unitId) return;
    let active = true;
    void fetch(
      `/api/v1/organizer/competitions?unitId=${encodeURIComponent(values.unitId)}&page=1&size=20`,
      { credentials: "same-origin" },
    )
      .then(async (response) => {
        if (!response.ok) throw new Error("Không tải được danh sách cuộc thi của đơn vị.");
        return response.json() as Promise<{
          data?: { id: string; title: string; status: string }[];
        }>;
      })
      .then((result) => {
        if (active) setExistingCompetitions(Array.isArray(result.data) ? result.data : []);
      })
      .catch((cause: unknown) => {
        if (active)
          setCompetitionListError(
            cause instanceof Error ? cause.message : "Không tải được danh sách cuộc thi.",
          );
      });
    return () => {
      active = false;
    };
  }, [values.unitId]);

  useEffect(() => {
    if (!focusField) return;
    const container = formRef.current;
    if (!container) return;
    const target =
      container.querySelector<HTMLElement>(`[name="${focusField}"]`) ??
      container.querySelector<HTMLElement>(
        `[data-field-group="${focusField}"] input, [data-field-group="${focusField}"] textarea`,
      );
    target?.focus();
    setFocusField(null);
  }, [step, focusField]);

  function clearFieldError(keys: readonly string[]) {
    setFieldErrors((prev) => {
      if (!keys.some((key) => key in prev)) return prev;
      const next = { ...prev };
      for (const key of keys) {
        delete next[key];
      }
      return next;
    });
  }

  function applyTemplate(nextTemplate: CompetitionTemplate) {
    setValues((current) => ({
      ...current,
      template: nextTemplate,
      rounds: buildTemplateRounds(nextTemplate),
    }));
    setRoundsCustomized(false);
    clearFieldError(["template", "rounds"]);
  }

  function update<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    clearFieldError([String(key)]);
  }

  function change(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) {
    const { name, value } = event.currentTarget;
    if (name === "template") {
      const nextTemplate = value as CompetitionTemplate;
      if (nextTemplate === values.template) return;
      if (roundsCustomized) {
        setPendingTemplate(nextTemplate);
        return;
      }
      applyTemplate(nextTemplate);
      return;
    }
    if (name === "unitId") {
      setExistingCompetitions([]);
      setCompetitionListError("");
      clearFieldError(["unitId"]);
      setValues((current) => ({ ...current, unitId: value }));
      return;
    }
    if (name === "title") {
      clearFieldError(slugManuallyEdited ? ["title"] : ["title", "slug"]);
      setValues((current) => ({
        ...current,
        title: value,
        ...(slugManuallyEdited ? {} : { slug: slugifyCompetitionTitle(value) }),
      }));
      return;
    }
    if (name === "slug") {
      setSlugManuallyEdited(true);
      clearFieldError(["slug"]);
      setValues((current) => ({ ...current, slug: value }));
      return;
    }
    clearFieldError([name]);
    setValues((current) => ({ ...current, [name]: value }));
  }

  function updateRubric(index: number, key: "name" | "description" | "priority", value: string) {
    update(
      "rubric",
      values.rubric.map((item, position) =>
        position === index ? { ...item, [key]: value } : item,
      ),
    );
  }

  function updateRound(
    index: number,
    key: "name" | "opensAt" | "deadlineAt" | "judgingDeadlineAt",
    value: string,
  ) {
    setRoundsCustomized(true);
    update(
      "rounds",
      values.rounds.map((item, position) =>
        position === index ? { ...item, [key]: value } : item,
      ),
    );
  }

  function addRound() {
    if (values.rounds.length >= 32767) return;
    setRoundsCustomized(true);
    const offsetBase = 20 + values.rounds.length * 6;
    update("rounds", [
      ...values.rounds,
      {
        name: `Vòng ${values.rounds.length + 1}`,
        opensAt: formatLocalDateTime(offsetBase),
        deadlineAt: formatLocalDateTime(offsetBase + 3),
        judgingDeadlineAt: formatLocalDateTime(offsetBase + 5),
      },
    ]);
  }

  function updateQuestion(index: number, value: string) {
    update(
      "dropQuestions",
      values.dropQuestions.map((question, position) => (position === index ? value : question)),
    );
  }

  async function request(path: string, method: string, body: unknown) {
    const sessionResponse = await fetch("/api/v1/auth/session", { credentials: "same-origin" });
    const session = (await sessionResponse.json()) as { csrfToken?: string };
    const response = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-csrf-token": session.csrfToken ?? "" },
      body: JSON.stringify(body),
    });
    const result = (await response.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
      hint?: string;
      sessionId?: string;
      error?: { message?: string; hint?: string };
    };
    if (!response.ok) {
      const serverMsg = result.error?.message ?? result.message;
      const serverHint = result.error?.hint ?? result.hint;
      throw new Error(
        [serverMsg, serverHint].filter(Boolean).join(" ") ||
          "Không thể lưu cuộc thi. Vui lòng thử lại.",
      );
    }
    return result;
  }

  async function saveDraft(): Promise<string | null> {
    setError("");
    setMessage("");
    const parsed = competitionDraftFormSchema.safeParse(values);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const rootKey = String(issue.path[0] ?? "form");
        if (!nextErrors[rootKey]) {
          nextErrors[rootKey] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      const firstIssue = parsed.error.issues[0];
      const firstKey = String(firstIssue?.path[0] ?? "");
      setError(firstIssue?.message ?? "Kiểm tra lại thông tin biểu mẫu.");
      if (firstKey) {
        const targetStep = stepIndexForField(firstKey);
        setStep(targetStep);
        setFocusField(firstKey);
      }
      return null;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      const payload = competitionId ? toCompetitionPatchBody(parsed.data) : parsed.data;
      const result = await request(
        competitionId
          ? `/api/v1/organizer/competitions/${competitionId}`
          : "/api/v1/organizer/competitions",
        competitionId ? "PATCH" : "POST",
        payload,
      );
      if (result.id) setCompetitionId(result.id);
      setSavedValues(values);
      const savedId = result.id ?? competitionId;
      let bannerNote = "";
      if (savedId && bannerFile !== null) {
        try {
          const sessionResponse = await fetch("/api/v1/auth/session", {
            credentials: "same-origin",
          });
          const session = (await sessionResponse.json()) as { csrfToken?: string };
          const formData = new FormData();
          formData.set("file", bannerFile);
          const bannerRes = await fetch(`/api/v1/organizer/competitions/${savedId}/banner`, {
            method: "PUT",
            credentials: "same-origin",
            headers: { "x-csrf-token": session.csrfToken ?? "" },
            body: formData,
          });
          if (!bannerRes.ok) {
            const errData = (await bannerRes.json().catch(() => ({}))) as { message?: string };
            bannerNote = ` (Chưa tải được ảnh bìa: ${errData.message ?? `HTTP ${bannerRes.status}`})`;
          } else {
            selectBannerFile(null);
            bannerNote = " Đã tải ảnh bìa lên.";
          }
        } catch {
          bannerNote = " (Chưa tải được ảnh bìa do lỗi mạng; bạn có thể tải lại ở trang quản trị.)";
        }
      }
      setMessage(`Bản nháp đã được lưu.${bannerNote}`);
      return savedId;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể lưu cuộc thi.");
    } finally {
      setBusy(false);
    }
    return null;
  }

  async function createTrial() {
    setError("");
    setMessage("");
    const id = competitionId ?? (await saveDraft());
    if (!id) return;
    setBusy(true);
    try {
      const created = await request(`/api/v1/organizer/competitions/${id}/drop-sessions`, "POST", {
        isTrial: true,
        startsInSeconds: 0,
        prompt: values.dropPrompt,
      });
      if (created.sessionId) {
        setTrialSessionId(created.sessionId);
      }
      setMessage(
        "Phiên thử đã bắt đầu. Thời lượng gồm 2 phút viết nhận định, 30 giây ghép phòng, 8 phút thảo luận và 90 giây lựa chọn.",
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể tạo phiên thử.");
    } finally {
      setBusy(false);
    }
  }

  const hasUnsaved = bannerFile !== null || JSON.stringify(values) !== JSON.stringify(savedValues);
  const inputClass =
    "mt-1 min-h-touch w-full rounded-lg border border-border-control bg-surface px-3 py-2 text-base text-text focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";
  const labelClass = "block text-sm font-semibold text-text";
  const field = (
    label: string,
    name: ScalarField,
    type = "text",
    required = true,
    hintId?: string,
  ) => {
    const err = fieldErrors[name];
    const errorId = `field-error-${name}`;
    return (
      <label className={labelClass}>
        {label}
        {required && (
          <span className="ml-1 text-danger" aria-hidden="true">
            *
          </span>
        )}
        <input
          className={`${inputClass} ${err ? "border-danger" : ""}`}
          name={name}
          type={type}
          value={values[name]}
          onChange={change}
          aria-invalid={err ? true : undefined}
          aria-describedby={[hintId, err && errorId].filter(Boolean).join(" ") || undefined}
          required={required}
        />
        {err && (
          <span id={errorId} className="mt-1 block text-sm font-normal text-danger">
            {err}
          </span>
        )}
      </label>
    );
  };

  return (
    <div className="mx-auto w-full max-w-5xl">
      <form
        ref={formRef}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void saveDraft();
        }}
      >
        <header className="mb-6 rounded-xl bg-hero px-6 py-5">
          <p className="text-sm font-semibold text-primary">Không gian Ban tổ chức</p>
          <h1 className="mt-1 text-2xl font-semibold">Tạo cuộc thi mới</h1>
          <p className="mt-1 text-sm text-muted">
            Tạo bản nháp từ biểu mẫu, cấu hình vòng thi, tiêu chí và lịch Phiên ghép đội.
          </p>
        </header>
        <section
          className="mb-6 rounded-lg border border-border bg-surface p-4 text-sm"
          aria-label="Quy tắc xét chọn"
        >
          <strong>Quy tắc xét chọn ở mọi vòng</strong>
          <p>
            Hội đồng chấm được chọn đội xếp sau nếu ghi rõ lý do; điểm và thứ hạng không đổi. Trưởng
            Ban giám khảo xác nhận trước khi Ban tổ chức công bố. Hãy ghi quy tắc này trong thể lệ.
          </p>
        </section>
        <nav
          aria-label="Các bước tạo cuộc thi"
          className="mb-6 rounded-lg border border-border bg-surface p-3"
        >
          <ol className="flex flex-wrap items-center gap-2 text-sm">
            {steps.map((name, index) => (
              <li
                key={name}
                aria-current={step === index ? "step" : undefined}
                className={`rounded-md px-3 py-2 ${index === step ? "bg-primary-subtle font-semibold text-primary-hover" : index < step ? "text-success" : "text-muted"}`}
              >
                {index < step ? "✓ " : `${index + 1}. `}
                {name}
              </li>
            ))}
          </ol>
        </nav>
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-danger bg-danger-subtle p-4 text-danger"
          >
            {error}
          </div>
        )}
        {message && (
          <p role="status" className="mb-4 rounded-lg bg-success-subtle p-4 text-success">
            {message}
          </p>
        )}
        {competitionId !== null && (
          <p className="mb-4">
            <Link
              href={`/organizer/competitions/${competitionId}`}
              className={actionStyles("secondary", "sm")}
            >
              Mở trang quản trị cuộc thi
            </Link>
          </p>
        )}
        <section className="rounded-xl border border-border bg-surface p-6 shadow-sm">
          {step === 0 && (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {competitionListError && (
                <p role="status" className="md:col-span-2 text-sm text-warning">
                  {competitionListError}
                </p>
              )}
              {existingCompetitions.length > 0 && (
                <p className="md:col-span-2 rounded-lg bg-surface-sunken p-3 text-sm text-muted">
                  Đơn vị hiện có {existingCompetitions.length} cuộc thi gần đây:{" "}
                  {existingCompetitions
                    .slice(0, 3)
                    .map((item) => item.title)
                    .join(" · ")}
                  {existingCompetitions.length > 3 ? " · …" : ""}
                </p>
              )}
              <label className={labelClass}>
                Đơn vị tổ chức<span className="ml-1 text-danger">*</span>
                <select
                  className={`${inputClass} ${fieldErrors.unitId ? "border-danger" : ""}`}
                  name="unitId"
                  value={values.unitId}
                  onChange={change}
                  disabled={Boolean(competitionId)}
                  aria-invalid={fieldErrors.unitId ? true : undefined}
                  aria-describedby={fieldErrors.unitId ? "field-error-unitId" : undefined}
                  required
                >
                  <option value="">Chọn đơn vị đã được duyệt</option>
                  {availableUnits.filter(canCreateIn).map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.name}
                    </option>
                  ))}
                </select>
                {fieldErrors.unitId && (
                  <span
                    id="field-error-unitId"
                    className="mt-1 block text-sm font-normal text-danger"
                  >
                    {fieldErrors.unitId}
                  </span>
                )}
                {unitLoadError && (
                  <span className="mt-1 block text-sm font-normal text-danger">
                    {unitLoadError}
                  </span>
                )}
                {!unitLoadError && !availableUnits.some(canCreateIn) && (
                  <span className="mt-1 block text-sm font-normal text-warning">
                    {cannotCreateText(availableUnits)}
                  </span>
                )}
              </label>
              <label className={labelClass}>
                Biểu mẫu<span className="ml-1 text-danger">*</span>
                <select
                  className={inputClass}
                  name="template"
                  value={values.template}
                  onChange={change}
                >
                  <option value="HACKATHON_48H">Hackathon 48 giờ</option>
                  <option value="STARTUP_3_ROUNDS">Khởi nghiệp 3 vòng</option>
                  <option value="DIGITAL_TRANSFORMATION">Chuyển đổi số</option>
                </select>
              </label>
              {field("Tên cuộc thi", "title")} {field("Đường dẫn ngắn", "slug")}{" "}
              {field("Lĩnh vực", "field", "text", false)}{" "}
              {field("Hạn đăng ký", "registrationDeadline", "datetime-local")}
              <div>
                {field("Email liên hệ", "contactEmail", "email", false, "contact-email-hint")}
                <p id="contact-email-hint" className="mt-1 text-sm text-muted">
                  {CONTACT_EMAIL_HINT}
                </p>
              </div>
            </div>
          )}
          {step === 1 && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                <div>{field("Sĩ số đội tối thiểu", "teamSizeMin", "number")}</div>
                <div>{field("Sĩ số đội tối đa", "teamSizeMax", "number")}</div>
                <div>
                  <label className={labelClass}>
                    <span className="flex min-h-touch items-center gap-2">
                      <input
                        type="checkbox"
                        checked={Number(values.minUniversities) >= 2}
                        onChange={(event) => {
                          if (event.target.checked) {
                            update(
                              "minUniversities",
                              Number(values.minUniversities) >= 2 ? values.minUniversities : "2",
                            );
                          } else {
                            update("minUniversities", "1");
                          }
                        }}
                        className="size-4 accent-primary"
                      />
                      <span>Bắt buộc liên trường Đại học Đà Nẵng</span>
                    </span>
                  </label>
                  {Number(values.minUniversities) >= 2 ? (
                    <div className="mt-1">
                      {field("Số trường tối thiểu trong đội", "minUniversities", "number")}
                    </div>
                  ) : (
                    <p className="mt-1 text-sm text-muted">
                      Không bắt buộc liên trường — mở tự do cho cả đội cùng trường và liên trường.
                    </p>
                  )}
                </div>
              </div>

              <div className="border-t border-border pt-5" data-field-group="prizeStructure">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="create-prize-structure" className={labelClass}>
                    Cơ cấu giải thưởng
                  </label>
                  <button
                    type="button"
                    className="min-h-target text-sm font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
                    onClick={() => update("prizeStructure", DEFAULT_PRIZE_STRUCTURE_TEMPLATE)}
                  >
                    Chèn mẫu Nhất / Nhì / Ba + Tiềm năng
                  </button>
                </div>
                <textarea
                  id="create-prize-structure"
                  name="prizeStructure"
                  rows={5}
                  maxLength={4000}
                  value={values.prizeStructure}
                  onChange={change}
                  placeholder={DEFAULT_PRIZE_STRUCTURE_TEMPLATE}
                  className={inputClass}
                />
                <p className="mt-1 text-xs text-muted">
                  Mỗi dòng một giải, dạng <code>Tên giải: Giá trị + Cúp / quyền lợi</code>. Trang
                  cuộc thi tự xếp bục Nhất, Nhì, Ba và nhóm giải phụ.
                </p>
              </div>

              <div className="border-t border-border pt-5" data-field-group="eligibilitySummary">
                <label htmlFor="create-eligibility-summary" className={labelClass}>
                  Yêu cầu &amp; Điều kiện cuộc thi
                </label>
                <textarea
                  id="create-eligibility-summary"
                  name="eligibilitySummary"
                  rows={4}
                  maxLength={4000}
                  value={values.eligibilitySummary}
                  onChange={change}
                  placeholder={
                    "Sinh viên các trường thành viên thuộc Đại học Đà Nẵng.\nKhông bắt buộc liên trường; khuyến khích đội đa ngành.\nSản phẩm dự thi chưa từng đạt giải Nhất cấp quốc gia."
                  }
                  className={inputClass}
                />
                <p className="mt-1 text-xs text-muted">
                  Mỗi dòng là một mục trong danh sách trên trang Chi tiết cuộc thi.
                </p>
              </div>

              <div className="border-t border-border pt-5">
                <label htmlFor="create-banner-file" className={labelClass}>
                  Ảnh bìa cuộc thi (Banner)
                </label>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <input
                    id="create-banner-file"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) => selectBannerFile(event.target.files?.[0] ?? null)}
                    className="min-h-touch min-w-0 max-w-full flex-1 rounded-lg border border-border-control bg-surface p-2 text-sm text-text"
                  />
                  {bannerFile !== null && (
                    <button
                      type="button"
                      className="min-h-touch rounded-lg border border-border-control px-3 text-sm font-medium text-text hover:bg-surface-sunken"
                      onClick={() => selectBannerFile(null)}
                    >
                      Bỏ chọn ảnh
                    </button>
                  )}
                </div>
                <p className="mt-1 text-xs text-muted">
                  Định dạng PNG, JPEG hoặc WebP, tối đa 5 MB (khuyến nghị tỉ lệ ngang 16:5). Ảnh sẽ
                  tự tải lên khi lưu bản nháp.
                </p>
                {bannerPreviewUrl !== null && (
                  <div className="mt-3 overflow-hidden rounded-xl border border-border bg-surface-sunken">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={bannerPreviewUrl}
                      alt="Xem trước ảnh bìa cuộc thi"
                      className="h-40 w-full object-cover sm:h-48"
                    />
                  </div>
                )}
              </div>
            </div>
          )}
          {step === 2 && (
            <div className="space-y-5" data-field-group="rounds">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">Các vòng thi</h2>
                <button
                  type="button"
                  className="min-h-target text-primary underline"
                  onClick={addRound}
                >
                  + Thêm vòng
                </button>
              </div>
              {fieldErrors.rounds && <p className="text-sm text-danger">{fieldErrors.rounds}</p>}
              {values.rounds.map((round, index) => (
                <fieldset
                  key={index}
                  className="grid grid-cols-1 gap-4 rounded-lg border border-border p-4 md:grid-cols-2"
                >
                  <legend className="px-2 font-semibold">Vòng {index + 1}</legend>
                  <label className={labelClass}>
                    Tên vòng
                    <input
                      className={inputClass}
                      value={round.name}
                      onChange={(e) => updateRound(index, "name", e.target.value)}
                    />
                  </label>
                  <label className={labelClass}>
                    Ngày mở vòng
                    <input
                      className={inputClass}
                      type="datetime-local"
                      value={round.opensAt}
                      onChange={(e) => updateRound(index, "opensAt", e.target.value)}
                    />
                  </label>
                  <label className={labelClass}>
                    Hạn nộp bài
                    <input
                      className={inputClass}
                      type="datetime-local"
                      value={round.deadlineAt}
                      onChange={(e) => updateRound(index, "deadlineAt", e.target.value)}
                    />
                  </label>
                  <label className={labelClass}>
                    Hạn chấm
                    <input
                      className={inputClass}
                      type="datetime-local"
                      value={round.judgingDeadlineAt}
                      onChange={(e) => updateRound(index, "judgingDeadlineAt", e.target.value)}
                    />
                  </label>
                </fieldset>
              ))}
            </div>
          )}
          {step === 3 && (
            <div data-field-group="rubric">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Tiêu chí chấm</h2>
                  <p className="text-sm text-muted">
                    Từ 3 đến 5 tiêu chí. Khi bằng điểm, tiêu chí xếp trên được so trước.
                  </p>
                </div>
                <button
                  type="button"
                  className="min-h-target text-primary underline"
                  onClick={() =>
                    values.rubric.length < 5 &&
                    update("rubric", [
                      ...values.rubric,
                      { name: "", description: "", priority: String(values.rubric.length + 1) },
                    ])
                  }
                >
                  + Thêm tiêu chí
                </button>
              </div>
              {fieldErrors.rubric && (
                <p className="mb-3 text-sm text-danger">{fieldErrors.rubric}</p>
              )}
              <div
                className="overflow-x-auto"
                tabIndex={0}
                role="region"
                aria-label="Bảng tiêu chí chấm"
              >
                <table className="w-full min-w-[720px] border-collapse text-left">
                  <thead className="sticky top-0 bg-surface-sunken">
                    <tr>
                      <th className="p-3">Thứ tự khi bằng điểm</th>
                      <th className="p-3">Tiêu chí</th>
                      <th className="p-3">Mô tả chuẩn đánh giá</th>
                      <th className="p-3">Thang</th>
                      <th className="p-3">Sắp xếp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {values.rubric.map((item, index) => (
                      <tr key={index} className="border-t border-border">
                        <td className="p-2">{index + 1}</td>
                        <td className="p-2">
                          <input
                            aria-label={`Tên tiêu chí ${index + 1}`}
                            className={inputClass}
                            value={item.name}
                            onChange={(e) => updateRubric(index, "name", e.target.value)}
                          />
                        </td>
                        <td className="p-2">
                          <textarea
                            aria-label={`Mô tả tiêu chí ${index + 1}`}
                            className={`${inputClass} min-h-20`}
                            value={item.description}
                            onChange={(e) => updateRubric(index, "description", e.target.value)}
                          />
                        </td>
                        <td className="p-2">1–10</td>
                        <td className="p-2">
                          <div className="flex gap-1">
                            <button
                              className="min-h-target min-w-target rounded border border-border-control"
                              type="button"
                              aria-label={`Đưa tiêu chí ${index + 1} lên`}
                              disabled={index === 0}
                              onClick={() => {
                                const next = [...values.rubric];
                                [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
                                update(
                                  "rubric",
                                  next.map((criterion, i) => ({
                                    ...criterion,
                                    priority: String(i + 1),
                                  })),
                                );
                              }}
                            >
                              ↑
                            </button>
                            <button
                              className="min-h-target min-w-target rounded border border-border-control"
                              type="button"
                              aria-label={`Đưa tiêu chí ${index + 1} xuống`}
                              disabled={index === values.rubric.length - 1}
                              onClick={() => {
                                const next = [...values.rubric];
                                [next[index + 1], next[index]] = [next[index]!, next[index + 1]!];
                                update(
                                  "rubric",
                                  next.map((criterion, i) => ({
                                    ...criterion,
                                    priority: String(i + 1),
                                  })),
                                );
                              }}
                            >
                              ↓
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {step === 4 && (
            <div className="space-y-5">
              <h2 className="text-lg font-semibold">Phiên ghép đội</h2>
              <label className={labelClass}>
                Đề bài tình huống<span className="ml-1 text-danger">*</span>
                <textarea
                  className={`${inputClass} min-h-32 ${fieldErrors.dropPrompt ? "border-danger" : ""}`}
                  name="dropPrompt"
                  value={values.dropPrompt}
                  onChange={change}
                  aria-invalid={fieldErrors.dropPrompt ? true : undefined}
                  aria-describedby={fieldErrors.dropPrompt ? "field-error-dropPrompt" : undefined}
                />
                {fieldErrors.dropPrompt && (
                  <span
                    id="field-error-dropPrompt"
                    className="mt-1 block text-sm font-normal text-danger"
                  >
                    {fieldErrors.dropPrompt}
                  </span>
                )}
                <span className="mt-1 block text-sm font-normal text-muted">
                  {values.dropPrompt.length} ký tự
                </span>
              </label>
              <fieldset
                className="rounded-lg border border-border p-4"
                data-field-group="dropQuestions"
              >
                <legend className="px-2 font-semibold">
                  Câu hỏi gợi mở soạn sẵn (hiện khi phòng im lặng 90 giây)
                </legend>
                {values.dropQuestions.map((question, index) => (
                  <label key={index} className={`${labelClass} mt-3`}>
                    Câu hỏi {index + 1}
                    <input
                      className={inputClass}
                      value={question}
                      onChange={(e) => updateQuestion(index, e.target.value)}
                    />
                  </label>
                ))}
              </fieldset>
              <label className={labelClass}>
                Lịch phiên chính thức (tùy chọn)
                <input
                  className={`${inputClass} ${fieldErrors.dropSchedule ? "border-danger" : ""}`}
                  name="dropSchedule"
                  type="datetime-local"
                  value={values.dropSchedule[0]?.startsAt ?? ""}
                  aria-invalid={fieldErrors.dropSchedule ? true : undefined}
                  aria-describedby={
                    fieldErrors.dropSchedule ? "field-error-dropSchedule" : undefined
                  }
                  onChange={(e) =>
                    update("dropSchedule", e.target.value ? [{ startsAt: e.target.value }] : [])
                  }
                />
                {fieldErrors.dropSchedule && (
                  <span
                    id="field-error-dropSchedule"
                    className="mt-1 block text-sm font-normal text-danger"
                  >
                    {fieldErrors.dropSchedule}
                  </span>
                )}
                <span className="mt-1 block text-sm font-normal text-muted">
                  Các phiên này chỉ được mở khi cuộc thi được phát hành; phiên thử bắt đầu ngay
                  không tính vào thống kê.
                </span>
              </label>
              <div className="flex flex-col items-start gap-3">
                <button
                  type="button"
                  className="min-h-touch rounded-lg border border-border-control px-4 font-semibold hover:bg-surface-sunken"
                  disabled={busy || !values.dropPrompt.trim()}
                  onClick={() => void createTrial()}
                >
                  {busy ? "Đang tạo phiên…" : "Chạy thử Phiên ghép đội"}
                </button>
                {trialSessionId && (
                  <div
                    data-testid="trial-session-info"
                    className="w-full rounded-lg border border-border bg-surface-sunken p-3 text-sm text-text"
                  >
                    <p>
                      <strong>Mã phiên thử:</strong>{" "}
                      <code className="font-mono text-xs">{trialSessionId}</code>
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Phiên thử được ẩn khỏi danh sách công khai. Chia sẻ mã phiên trên để người
                      tham gia thử nghiệm đăng ký trực tiếp theo phiên.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
          {step === 5 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold">Xem lại cuộc thi</h2>
              <p className="rounded-lg bg-surface-sunken p-4">
                {values.title || "Tên cuộc thi"} · {values.field || "Lĩnh vực"} · Đội{" "}
                {values.teamSizeMin}–{values.teamSizeMax} người,{" "}
                {Number(values.minUniversities) <= 1
                  ? "không bắt buộc liên trường"
                  : `ít nhất ${values.minUniversities} trường`}
                .
              </p>
              {values.contactEmail.trim() !== "" && (
                <p className="text-sm text-muted [overflow-wrap:anywhere]">
                  <strong>Email liên hệ (công khai):</strong> {values.contactEmail.trim()}
                </p>
              )}
              {values.prizeStructure.trim() !== "" && (
                <div className="rounded-lg border border-border p-4">
                  <h3 className="font-semibold">Cơ cấu giải thưởng</h3>
                  <p className="mt-1 whitespace-pre-line text-sm text-muted">
                    {values.prizeStructure}
                  </p>
                </div>
              )}
              {values.eligibilitySummary.trim() !== "" && (
                <div className="rounded-lg border border-border p-4">
                  <h3 className="font-semibold">Yêu cầu cuộc thi</h3>
                  <p className="mt-1 whitespace-pre-line text-sm text-muted">
                    {values.eligibilitySummary}
                  </p>
                </div>
              )}
              <p className="text-sm text-muted">
                <strong>Ảnh bìa:</strong>{" "}
                {bannerFile !== null
                  ? `Đã chọn ${bannerFile.name} (sẽ tải lên khi lưu)`
                  : "Chưa chọn, có thể thêm sau ở trang quản trị cùng màu và logo"}
              </p>
              <div>
                <h3 className="font-semibold">{values.rounds.length} vòng thi</h3>
                <ul className="list-disc pl-6">
                  {values.rounds.map((round, index) => (
                    <li key={index}>
                      {round.name}: {round.opensAt} – hạn nộp {round.deadlineAt}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="font-semibold">{values.rubric.length} tiêu chí chấm</h3>
                <ol className="list-decimal pl-6">
                  {values.rubric.map((item, index) => (
                    <li key={index}>{item.name || "Chưa đặt tên"}</li>
                  ))}
                </ol>
              </div>
              <p className="rounded-lg border border-border p-4">
                <strong>Đề bài Phiên ghép đội:</strong> {values.dropPrompt}
              </p>
              <p className="text-sm text-muted">
                Lưu sẽ tạo cuộc thi ở trạng thái nháp. Chỉ đơn vị đã được duyệt mới có thể tạo và
                phát hành cuộc thi.
              </p>
            </div>
          )}
          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
            <button
              type="button"
              className="min-h-touch rounded-lg border border-border-control px-4 font-semibold"
              disabled={step === 0 || busy}
              onClick={() => setStep((current) => current - 1)}
            >
              ← Quay lại
            </button>
            <span role="status" aria-live="polite" className="text-sm text-muted">
              {competitionId && !hasUnsaved ? "Bản nháp đã được lưu" : "Các thay đổi chưa lưu"}
            </span>
            <div className="flex min-w-0 gap-2 max-sm:w-full max-sm:flex-col">
              {step > 0 && (
                <button
                  type="button"
                  className="min-h-touch rounded-lg border border-border-control px-4 font-semibold"
                  disabled={busy}
                  onClick={() => void saveDraft()}
                >
                  {busy ? "Đang lưu…" : "Lưu nháp"}
                </button>
              )}
              {step < 5 ? (
                <button
                  key="next-step"
                  type="button"
                  className="min-h-touch rounded-lg bg-primary px-5 font-semibold text-white hover:bg-primary-hover"
                  onClick={() => setStep((current) => current + 1)}
                >
                  Tiếp: {steps[step + 1]} →
                </button>
              ) : (
                <button
                  key="submit-draft"
                  type="submit"
                  disabled={busy}
                  className="min-h-touch rounded-lg bg-primary px-5 font-semibold text-white hover:bg-primary-hover"
                >
                  {busy ? "Đang lưu…" : competitionId ? "Cập nhật bản nháp" : "Lưu cuộc thi nháp"}
                </button>
              )}
            </div>
          </div>
        </section>
      </form>
      <ConfirmDialog
        open={pendingTemplate !== null}
        title="Áp dụng vòng thi từ biểu mẫu mới?"
        description="Đổi biểu mẫu sẽ thay hết các vòng thi bạn đã sửa. Thông tin chung vẫn giữ."
        confirmLabel="Áp dụng vòng mẫu mới"
        cancelLabel="Giữ vòng hiện tại"
        onClose={() => setPendingTemplate(null)}
        onConfirm={() => {
          if (pendingTemplate) {
            applyTemplate(pendingTemplate);
          }
          setPendingTemplate(null);
        }}
      />
      <UnsavedChangesGuard when={hasUnsaved} />
    </div>
  );
}
