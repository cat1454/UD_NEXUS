"use client";
// Trang Đơn vị tổ chức (/organizer/units/new). Người đã có đơn vị thấy "Đơn vị của tôi" trước, mỗi đơn
// vị một thẻ trạng thái kèm bước tiếp theo; biểu mẫu đăng ký mới gập sau nút "Đăng ký đơn vị mới".
// Người chưa có đơn vị thấy biểu mẫu ngay. "Bổ sung hồ sơ" mở biểu mẫu đã điền sẵn, cuộn tới và đặt
// focus vào tiêu đề biểu mẫu. Nhãn trạng thái dùng chung với trang Thẩm định của Quản trị. Nút gửi là
// CTA đen duy nhất của màn (SC-21), khóa kèm dòng lý do tới khi các ô có dấu * đã điền.
import { isManagingUnitType, isSelfRegisteredUnitType } from "@ud-nexus/core/organizer";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { FeedbackNote } from "@/components/admin/feedback-note";
import { OrganizerLogo } from "@/components/competitions/organizer-logo";
import {
  Button,
  EmptyState,
  ActionError,
  networkActionError,
  type ActionErrorValue,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  StatusBadge,
  TextField,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";
import {
  ApiClientError,
  createOrganizerUnit,
  listMyOrganizerUnits,
  listUniversities,
  updateOrganizerUnit,
  type OrganizerUnitItem,
  type UniversityOption,
} from "@/lib/organizer/portal-client";
import {
  createOrganizerUnitSchema,
  updateOrganizerUnitSchema,
  type OrganizerUnitType,
} from "@/lib/organizer/portal-schemas";

import { ParentUnitField } from "./parent-unit-field";
import { UnitEvidenceField, type EvidenceMode } from "./unit-evidence-field";
import { UnitLogoEditor } from "./unit-logo-editor";
import { SelectField } from "./select-field";
import {
  UNIT_TYPE_OPTIONS,
  formatUniversityOption,
  formatVnDateTime,
  memberRoleText,
  pendingReviewText,
  unitStatusText,
  unitTypeText,
} from "./unit-labels";

type FormState = {
  /** Mã trường, hoặc `UDN_SCOPE_VALUE` với Đoàn, Hội cấp Đại học Đà Nẵng. */
  universityId: string;
  /** Rỗng: chưa chọn đơn vị quản lý. */
  parentUnitId: string;
  name: string;
  unitType: OrganizerUnitType;
  contactName: string;
  contactEmail: string;
  evidenceUrl: string;
};

const EMPTY_FORM: FormState = {
  universityId: "",
  parentUnitId: "",
  name: "",
  unitType: "CLUB",
  contactName: "",
  contactEmail: "",
  evidenceUrl: "",
};

/** Ô bắt buộc của biểu mẫu: nút gửi khóa tới khi các ô này có nội dung (design-system.md §11). */
const REQUIRED_FIELDS = [
  "universityId",
  "name",
  "unitType",
  "parentUnitId",
  "contactName",
  "contactEmail",
] as const satisfies readonly (keyof FormState)[];

/** Lựa chọn "cấp ĐHĐN" trong ô trường; API nhận `null`. */
const UDN_SCOPE_VALUE = "UDN";

function toUniversityId(value: string): string | null {
  return value === UDN_SCOPE_VALUE ? null : value;
}

/** Đổi loại thì cấp trên cũ có thể sai nhánh; CLB, Khoa, Trường không có cấp ĐHĐN. */
function changeUnitType(form: FormState, unitType: OrganizerUnitType): FormState {
  const isScopeInvalid = form.universityId === UDN_SCOPE_VALUE && !isManagingUnitType(unitType);
  return {
    ...form,
    unitType,
    parentUnitId: "",
    universityId: isScopeInvalid ? "" : form.universityId,
  };
}

const NO_PARENT_TEXT =
  "Hồ sơ chưa có đơn vị quản lý. Quản trị viên Đại học Đà Nẵng sẽ gắn đơn vị quản lý để duyệt.";

function toFormState(unit: OrganizerUnitItem): FormState {
  return {
    universityId: unit.universityId ?? UDN_SCOPE_VALUE,
    parentUnitId: unit.parentUnit?.id ?? "",
    name: unit.name,
    unitType: unit.unitType,
    contactName: unit.contactName,
    contactEmail: unit.contactEmail,
    evidenceUrl: unit.evidenceUrl ?? "",
  };
}

function changedLabel(text: string, isChanged: boolean): ReactNode {
  if (!isChanged) return text;
  return (
    <>
      {text}
      <span className="ml-2 inline-flex items-center gap-1 text-sm font-normal text-success">
        <Icon name="check" />
        Đã sửa
      </span>
    </>
  );
}

function UnitCard({
  unit,
  universityName,
  memberCount,
  highlighted,
  onSupplement,
  universityCode,
  onLogoChange,
}: {
  readonly universityCode: string;
  readonly onLogoChange: (logoUrl: string | null) => void;
  readonly unit: OrganizerUnitItem;
  readonly universityName: string | null;
  readonly memberCount: number | undefined;
  readonly highlighted: boolean;
  readonly onSupplement: (unit: OrganizerUnitItem) => void;
}) {
  const facts = [
    unitTypeText(unit.unitType),
    universityName,
    unit.parentUnit ? `Trực thuộc ${unit.parentUnit.name}` : null,
    `Bạn là ${memberRoleText(unit.role)}`,
  ].filter(Boolean);
  return (
    <li
      className={cx(
        "flex flex-col gap-3 rounded-md border bg-surface p-4 shadow-sm",
        unit.status === "NEEDS_INFO" ? "border-warning" : "border-border",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <OrganizerLogo logoUrl={unit.logoUrl} universityCode={universityCode} size="lg" />
        <h3 className="min-w-0 flex-1 text-lg font-semibold break-words text-text">{unit.name}</h3>
        <span
          key={highlighted ? `${unit.status}-pop` : unit.status}
          className={cx("inline-flex", highlighted && "ui-pop")}
        >
          <StatusBadge status={unit.status} label={unitStatusText(unit.status)} />
        </span>
      </div>
      <p className="text-sm text-muted">{facts.join(" · ")}</p>

      {unit.suspendedAt && (
        <div className="flex flex-col gap-1 rounded-md bg-danger-subtle p-3 text-sm text-text">
          <p className="break-words">
            <span className="font-semibold">Đang bị tạm dừng: </span>
            {unit.suspendedReason}
          </p>
          <p className="text-muted">
            Đơn vị chưa tạo, phát hành cuộc thi, mời thành viên hay duyệt cấp dưới được. Cuộc thi đã
            phát hành vẫn chạy. Liên hệ Quản trị viên Đại học Đà Nẵng để được mở lại.
          </p>
        </div>
      )}

      {unit.status === "APPROVED" && (
        <div className="flex flex-wrap gap-2">
          <Link
            className={actionStyles("secondary", "sm")}
            href={`/organizer/units/${unit.id}/members`}
          >
            {memberCount === undefined ? "Thành viên" : `Thành viên (${memberCount})`}
          </Link>
          {unit.role === "LEAD" && isManagingUnitType(unit.unitType) && (
            <Link
              className={actionStyles("secondary", "sm")}
              href={`/organizer/units/${unit.id}/child-units`}
            >
              Đơn vị trực thuộc
            </Link>
          )}
          {unit.role === "LEAD" && !unit.suspendedAt && (
            <Link className={actionStyles("primary", "sm")} href="/organizer/competitions/new">
              Tạo cuộc thi
            </Link>
          )}
        </div>
      )}

      {unit.status === "APPROVED" && unit.role === "LEAD" && !unit.suspendedAt && (
        <UnitLogoEditor
          unitId={unit.id}
          unitName={unit.name}
          hasLogo={Boolean(unit.logoUrl)}
          onChange={onLogoChange}
        />
      )}

      {unit.status === "NEEDS_INFO" && (
        <>
          <div className="flex items-start gap-2 rounded-md bg-warning-subtle p-3 text-sm text-text">
            <Icon name="alert" className="mt-1 shrink-0 text-warning" />
            <p className="min-w-0 break-words">
              <span className="font-semibold">Người thẩm định nhắn: </span>
              {unit.reviewNote ?? "Hồ sơ cần bổ sung thêm thông tin."}
            </p>
          </div>
          <div>
            <Button size="sm" onClick={() => onSupplement(unit)}>
              Bổ sung hồ sơ<span className="sr-only"> {unit.name}</span>
            </Button>
          </div>
        </>
      )}

      {unit.status === "PENDING" && (
        <p className="flex items-start gap-2 text-sm text-muted">
          <Icon name="clock" className="mt-1 shrink-0" />
          <span>
            Gửi lúc {formatVnDateTime(unit.submittedAt ?? unit.createdAt)}.{" "}
            {pendingReviewText(unit, NO_PARENT_TEXT)}
          </span>
        </p>
      )}

      {unit.status === "REJECTED" && (
        <div className="flex flex-col gap-1 rounded-md bg-danger-subtle p-3 text-sm text-text">
          {unit.reviewNote && (
            <p className="break-words">
              <span className="font-semibold">Lý do: </span>
              {unit.reviewNote}
            </p>
          )}
          <p className="text-muted">Bạn có thể đăng ký lại bằng một hồ sơ mới.</p>
        </div>
      )}
    </li>
  );
}

export function UnitRegistrationView({
  initialUniversities,
  initialUnits,
  memberCounts = {},
}: {
  initialUniversities?: readonly UniversityOption[];
  initialUnits?: readonly OrganizerUnitItem[];
  /** Số thành viên đang hoạt động theo mã đơn vị (trang máy chủ đếm sẵn; API danh sách chưa có). */
  memberCounts?: Readonly<Record<string, number>>;
} = {}) {
  const hasServerData = initialUniversities !== undefined && initialUnits !== undefined;
  const [universities, setUniversities] = useState<UniversityOption[]>(() => [
    ...(initialUniversities ?? []),
  ]);
  const [units, setUnits] = useState<OrganizerUnitItem[]>(() => [...(initialUnits ?? [])]);
  const [loading, setLoading] = useState(!hasServerData);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);

  const [form, setForm] = useState<FormState>(() => ({
    ...EMPTY_FORM,
    universityId: initialUniversities?.[0]?.id ?? "",
  }));
  const [evidenceMode, setEvidenceMode] = useState<EvidenceMode>("file");
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingUnitId, setEditingUnitId] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<ActionErrorValue | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [highlightedUnitId, setHighlightedUnitId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [focusToken, setFocusToken] = useState(0);

  const formHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const formSectionRef = useRef<HTMLElement | null>(null);
  const formId = useId();
  const universitySelectId = `${formId}-university`;
  const unitTypeSelectId = `${formId}-type`;

  const loadData = useCallback(async () => {
    setLoadError(null);
    const [univResult, unitResult] = await Promise.allSettled([
      listUniversities(),
      listMyOrganizerUnits(),
    ]);
    const univList = univResult.status === "fulfilled" ? univResult.value : [];
    setUniversities(univList);
    if (unitResult.status === "fulfilled") {
      setUnits(unitResult.value);
      setLoadError(
        univResult.status === "rejected" ? "Không tải được danh sách trường thành viên." : null,
      );
    } else {
      setLoadError(
        unitResult.reason instanceof Error
          ? unitResult.reason.message
          : "Không tải được danh sách đơn vị của bạn.",
      );
    }
    setForm((prev) => ({
      ...prev,
      universityId: prev.universityId || univList[0]?.id || "",
    }));
  }, []);

  // Khi khung trang còn khóa menu lúc chuyển trang (workspace-pending), metadata của trang chưa kịp
  // áp dụng nên tiêu đề tab có thể trống; đặt tạm để tab không mất tên (e2e organizer-portal SC-21).
  useEffect(() => {
    if (!document.title) document.title = "Đơn vị tổ chức · UD_NEXUS";
  }, []);

  useEffect(() => {
    if (hasServerData) return;
    let active = true;
    void Promise.allSettled([listUniversities(), listMyOrganizerUnits()])
      .then(([univResult, unitResult]) => {
        if (!active) return;
        const univList = univResult.status === "fulfilled" ? univResult.value : [];
        setUniversities(univList);
        if (unitResult.status === "fulfilled") {
          setUnits(unitResult.value);
          setLoadError(
            univResult.status === "rejected" ? "Không tải được danh sách trường thành viên." : null,
          );
        } else {
          setLoadError(
            unitResult.reason instanceof Error
              ? unitResult.reason.message
              : "Không tải được danh sách đơn vị của bạn.",
          );
        }
        setForm((prev) => ({
          ...prev,
          universityId: prev.universityId || univList[0]?.id || "",
        }));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [hasServerData]);

  // Mở biểu mẫu (đăng ký mới hoặc bổ sung) thì cuộn tới và đặt focus vào tiêu đề để trình đọc màn hình
  // đọc ngay đang ở đâu; tôn trọng người dùng giảm chuyển động.
  useEffect(() => {
    if (focusToken === 0) return;
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    formSectionRef.current?.scrollIntoView?.({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
    formHeadingRef.current?.focus({ preventScroll: true });
  }, [focusToken]);

  const hasUnits = units.length > 0;
  const showForm = !hasUnits || formOpen;
  const editingUnit = editingUnitId ? units.find((unit) => unit.id === editingUnitId) : undefined;
  const universityName = (id: string | null) =>
    id === null
      ? "Đại học Đà Nẵng"
      : (universities.find((university) => university.id === id)?.name ?? null);

  function resetForm() {
    setForm({ ...EMPTY_FORM, universityId: universities[0]?.id ?? "" });
    setEvidenceMode("file");
    setEvidenceFile(null);
    setFieldErrors({});
    setSubmitError(null);
  }

  function openNewForm() {
    setEditingUnitId(null);
    resetForm();
    setSubmitSuccess(null);
    setFormOpen(true);
    setFocusToken((n) => n + 1);
  }

  function startEditNeedsInfo(unit: OrganizerUnitItem) {
    setEditingUnitId(unit.id);
    setFieldErrors({});
    setSubmitError(null);
    setSubmitSuccess(null);
    setEvidenceMode(unit.evidenceUrl === null ? "file" : "link");
    setEvidenceFile(null);
    const current = toFormState(unit);
    // Khoa, Trường cũ không gửi lại được nữa, nên bắt đầu từ loại đầu tiên trong danh sách.
    setForm(
      isSelfRegisteredUnitType(current.unitType)
        ? current
        : changeUnitType(current, EMPTY_FORM.unitType),
    );
    setFormOpen(true);
    setFocusToken((n) => n + 1);
  }

  function closeForm() {
    setEditingUnitId(null);
    resetForm();
    setFormOpen(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setSubmitError(null);
    setSubmitSuccess(null);

    const schema = editingUnitId ? updateOrganizerUnitSchema : createOrganizerUnitSchema;
    const payload = {
      ...form,
      universityId: toUniversityId(form.universityId),
      evidenceUrl: evidenceMode === "link" ? form.evidenceUrl : undefined,
      evidenceFile: evidenceMode === "file" ? (evidenceFile ?? undefined) : undefined,
    };
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    try {
      let savedId: string | null = null;
      if (editingUnitId) {
        const saved = await updateOrganizerUnit(editingUnitId, parsed.data);
        savedId = saved.id;
        setSubmitSuccess(
          `Đã gửi lại hồ sơ ${form.name.trim()}. Hồ sơ quay về trạng thái Chờ thẩm định.`,
        );
      } else {
        const saved = await createOrganizerUnit(createOrganizerUnitSchema.parse(payload));
        savedId = saved.id;
        setSubmitSuccess(
          `Đã gửi hồ sơ ${form.name.trim()}. ${pendingReviewText(saved, NO_PARENT_TEXT)}`,
        );
      }
      setHighlightedUnitId(savedId);
      setEditingUnitId(null);
      setFormOpen(false);
      resetForm();
      await loadData();
    } catch (err) {
      setSubmitError(
        err instanceof ApiClientError
          ? { message: err.message, hint: err.hint, errorCode: err.code }
          : (networkActionError(err) ?? { message: "Chưa gửi được hồ sơ. Vui lòng thử lại." }),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function retryLoad() {
    setReloading(true);
    try {
      await loadData();
    } finally {
      setReloading(false);
    }
  }

  if (loading) {
    return <LoadingSkeleton variant="card" count={2} label="Đang tải đơn vị của bạn" />;
  }

  const hasEvidence =
    evidenceMode === "link"
      ? form.evidenceUrl.trim() !== ""
      : evidenceFile !== null || Boolean(editingUnit?.evidenceFile);
  const missingRequired = !hasEvidence || REQUIRED_FIELDS.some((key) => form[key].trim() === "");

  // Khi bổ sung hồ sơ: ô nào đã đổi so với bản đã gửi thì gắn "Đã sửa" để người dùng thấy mình đã
  // xử lý những gì Quản trị nhắn (API không chỉ ra ô cần sửa, nên đánh dấu ô đã sửa thay thế).
  const original: FormState | null = editingUnit ? toFormState(editingUnit) : null;
  const canKeepParent =
    original !== null &&
    form.unitType === original.unitType &&
    form.universityId === original.universityId;
  const fieldLabel = (text: string, key: keyof FormState): ReactNode =>
    changedLabel(text, original !== null && form[key].trim() !== original[key].trim());
  const isEvidenceChanged =
    original !== null &&
    (evidenceMode === "file"
      ? evidenceFile !== null
      : form.evidenceUrl.trim() !== original.evidenceUrl);

  const formTitle = editingUnit
    ? `Bổ sung hồ sơ · ${editingUnit.name}`
    : hasUnits
      ? "Đăng ký đơn vị mới"
      : "Thông tin đơn vị";

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <header className="ui-enter flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-2xl font-semibold text-text">
            {hasUnits ? "Đơn vị tổ chức" : "Đăng ký đơn vị tổ chức"}
          </h1>
          <p className="text-muted">
            {hasUnits
              ? "Đơn vị được duyệt mới tạo được cuộc thi và mời thành viên."
              : "Gửi hồ sơ để đơn vị quản lý trực tiếp duyệt. Sau khi được duyệt, bạn tạo được cuộc thi và mời thành viên Ban tổ chức."}
          </p>
        </div>
        {hasUnits && !formOpen && (
          <Button variant="secondary" onClick={openNewForm}>
            Đăng ký đơn vị mới
          </Button>
        )}
      </header>

      {loadError ? (
        <ErrorAlert
          title="Chưa tải đủ thông tin"
          message={loadError}
          onRetry={() => void retryLoad()}
          retrying={reloading}
        />
      ) : null}

      {submitSuccess && (
        <FeedbackNote onDismiss={() => setSubmitSuccess(null)}>{submitSuccess}</FeedbackNote>
      )}

      {hasUnits && (
        <section aria-labelledby={`${formId}-mine`} className="flex flex-col gap-3">
          <h2 id={`${formId}-mine`} className="text-lg font-semibold text-text">
            Đơn vị của tôi
          </h2>
          <ul className="ui-stagger grid gap-4 md:grid-cols-2">
            {units.map((unit) => (
              <UnitCard
                key={unit.id}
                unit={unit}
                universityName={universityName(unit.universityId)}
                memberCount={memberCounts[unit.id]}
                highlighted={unit.id === highlightedUnitId}
                universityCode={
                  universities.find(({ id }) => id === unit.universityId)?.code ?? "UDN"
                }
                onLogoChange={(logoUrl) =>
                  setUnits((current) =>
                    current.map((item) => (item.id === unit.id ? { ...item, logoUrl } : item)),
                  )
                }
                onSupplement={startEditNeedsInfo}
              />
            ))}
          </ul>
        </section>
      )}

      {!hasUnits && loadError === null && universities.length === 0 && (
        <EmptyState
          title="Chưa có trường để chọn"
          description="Danh sách trường thành viên đang trống. Hãy thử tải lại sau ít phút."
          action={
            <Button variant="secondary" loading={reloading} onClick={() => void retryLoad()}>
              Tải lại
            </Button>
          }
        />
      )}

      {showForm && (
        <section
          id={`${formId}-section`}
          ref={formSectionRef}
          aria-labelledby={`${formId}-title`}
          className={cx(
            "flex scroll-mt-24 flex-col gap-4 rounded-md border bg-surface p-5 shadow-sm sm:p-6",
            editingUnit ? "border-warning" : "border-border",
            hasUnits && "ui-enter",
          )}
        >
          <div className="flex flex-col gap-1">
            <h2
              id={`${formId}-title`}
              ref={formHeadingRef}
              tabIndex={-1}
              className="text-lg font-semibold break-words text-text outline-none"
            >
              {formTitle}
            </h2>
            <p className="text-sm text-muted">
              {editingUnit
                ? "Sửa các ô theo lời nhắn rồi gửi lại. Ô bạn đã đổi được đánh dấu “Đã sửa”."
                : "Đoàn, Hội Sinh viên Đại học Đà Nẵng và Ban, Đơn vị tương đương do Quản trị viên cấp, không đăng ký ở đây. Người thẩm định dùng minh chứng để xác nhận đơn vị có thật."}{" "}
              Ô có dấu <span className="text-danger">*</span> là bắt buộc.
            </p>
          </div>

          {editingUnit?.reviewNote && (
            <div className="flex items-start gap-2 rounded-md bg-warning-subtle p-3 text-sm text-text">
              <Icon name="alert" className="mt-1 shrink-0 text-warning" />
              <p className="min-w-0 break-words">
                <span className="font-semibold">Người thẩm định nhắn: </span>
                {editingUnit.reviewNote}
              </p>
            </div>
          )}

          <ActionError error={submitError} />

          <form className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(e)} noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                id={universitySelectId}
                label={fieldLabel("Trường trực thuộc", "universityId")}
                required
                value={form.universityId}
                onChange={(value) =>
                  setForm((f) => ({ ...f, universityId: value, parentUnitId: "" }))
                }
                error={fieldErrors.universityId}
              >
                <option value="">Chọn trường</option>
                {isManagingUnitType(form.unitType) && (
                  <option value={UDN_SCOPE_VALUE}>Cấp Đại học Đà Nẵng</option>
                )}
                {universities.map((u) => (
                  <option key={u.id} value={u.id}>
                    {formatUniversityOption(u)}
                  </option>
                ))}
              </SelectField>

              <SelectField
                id={unitTypeSelectId}
                label={fieldLabel("Loại đơn vị", "unitType")}
                required
                value={form.unitType}
                onChange={(value) => setForm((f) => changeUnitType(f, value as OrganizerUnitType))}
                error={fieldErrors.unitType}
              >
                {UNIT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </SelectField>
            </div>

            <ParentUnitField
              label={fieldLabel("Đơn vị quản lý trực tiếp", "parentUnitId")}
              unitType={form.unitType}
              universityId={
                form.universityId === "" ? undefined : toUniversityId(form.universityId)
              }
              value={form.parentUnitId}
              keptParent={canKeepParent ? editingUnit?.parentUnit : null}
              onChange={(parentUnitId) => setForm((f) => ({ ...f, parentUnitId }))}
              error={fieldErrors.parentUnitId}
            />

            <TextField
              label={fieldLabel("Tên đơn vị", "name")}
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              error={fieldErrors.name}
              placeholder="Ví dụ: CLB Tin học DUT"
              required
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={fieldLabel("Người phụ trách", "contactName")}
                value={form.contactName}
                onChange={(e) => setForm((f) => ({ ...f, contactName: e.target.value }))}
                error={fieldErrors.contactName}
                placeholder="Họ và tên"
                autoComplete="name"
                required
              />
              <TextField
                label={fieldLabel("Email liên hệ", "contactEmail")}
                type="email"
                value={form.contactEmail}
                onChange={(e) => setForm((f) => ({ ...f, contactEmail: e.target.value }))}
                error={fieldErrors.contactEmail}
                placeholder="btc@dut.udn.vn"
                autoComplete="email"
                required
              />
            </div>

            <UnitEvidenceField
              key={editingUnitId ?? "new"}
              label={changedLabel("Minh chứng", isEvidenceChanged)}
              mode={evidenceMode}
              onModeChange={(mode) => {
                setEvidenceMode(mode);
                setEvidenceFile(null);
              }}
              currentFileName={editingUnit?.evidenceFile?.name ?? null}
              onFileChange={setEvidenceFile}
              link={form.evidenceUrl}
              onLinkChange={(evidenceUrl) => setForm((f) => ({ ...f, evidenceUrl }))}
              error={fieldErrors.evidenceFile ?? fieldErrors.evidenceUrl}
            />

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                type="submit"
                variant="cta"
                loading={submitting}
                disabledReason={
                  !submitting && missingRequired ? "Điền đủ các ô có dấu * để gửi" : undefined
                }
              >
                {submitting ? "Đang gửi…" : editingUnit ? "Gửi lại hồ sơ" : "Gửi đăng ký đơn vị"}
              </Button>
              {hasUnits && (
                <Button
                  variant="secondary"
                  disabledReason={submitting ? "Đang gửi hồ sơ" : undefined}
                  onClick={closeForm}
                >
                  Hủy
                </Button>
              )}
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
