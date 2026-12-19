"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Button,
  Card,
  EmptyState,
  ErrorAlert,
  LoadingSkeleton,
  StatusBadge,
  TextField,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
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

const UNIT_TYPE_OPTIONS: { value: OrganizerUnitType; label: string }[] = [
  { value: "CLUB", label: "Câu lạc bộ / Đội / Nhóm" },
  { value: "YOUTH_UNION", label: "Đoàn Thanh niên / Hội Sinh viên" },
  { value: "FACULTY", label: "Khoa / Bộ môn" },
  { value: "UNIVERSITY", label: "Trường thành viên" },
];

type FormState = {
  universityId: string;
  name: string;
  unitType: OrganizerUnitType;
  contactName: string;
  contactEmail: string;
  evidenceUrl: string;
};

const EMPTY_FORM: FormState = {
  universityId: "",
  name: "",
  unitType: "CLUB",
  contactName: "",
  contactEmail: "",
  evidenceUrl: "",
};

export function UnitRegistrationView({
  initialUniversities,
  initialUnits,
}: {
  initialUniversities?: readonly UniversityOption[];
  initialUnits?: readonly OrganizerUnitItem[];
} = {}) {
  const hasServerData = initialUniversities !== undefined && initialUnits !== undefined;
  const [universities, setUniversities] = useState<UniversityOption[]>(() => [
    ...(initialUniversities ?? []),
  ]);
  const [units, setUnits] = useState<OrganizerUnitItem[]>(() => [...(initialUnits ?? [])]);
  const [loading, setLoading] = useState(!hasServerData);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [form, setForm] = useState<FormState>(() => ({
    ...EMPTY_FORM,
    universityId: initialUniversities?.[0]?.id ?? "",
  }));
  const [editingUnitId, setEditingUnitId] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [univResult, unitResult] = await Promise.allSettled([
        listUniversities(),
        listMyOrganizerUnits(),
      ]);
      const univList = univResult.status === "fulfilled" ? univResult.value : [];
      setUniversities(univList);
      if (unitResult.status === "fulfilled") {
        setUnits(unitResult.value);
      } else {
        setLoadError(
          unitResult.reason instanceof Error
            ? unitResult.reason.message
            : "Không thể tải danh sách đơn vị của tôi.",
        );
      }
      if (univResult.status === "rejected" && unitResult.status === "fulfilled") {
        setLoadError("Không thể tải danh sách trường thành viên.");
      }
      setForm((prev) => ({
        ...prev,
        universityId: prev.universityId || univList[0]?.id || "",
      }));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!document.title) {
      document.title = "Đăng ký đơn vị tổ chức · UD_NEXUS";
    }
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
            univResult.status === "rejected" ? "Không thể tải danh sách trường thành viên." : null,
          );
        } else {
          setLoadError(
            unitResult.reason instanceof Error
              ? unitResult.reason.message
              : "Không thể tải danh sách đơn vị của tôi.",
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

  function startEditNeedsInfo(unit: OrganizerUnitItem) {
    setEditingUnitId(unit.id);
    setFieldErrors({});
    setSubmitError(null);
    setSubmitSuccess(null);
    setForm({
      universityId: unit.universityId,
      name: unit.name,
      unitType: unit.unitType,
      contactName: unit.contactName,
      contactEmail: unit.contactEmail,
      evidenceUrl: unit.evidenceUrl ?? "",
    });
  }

  function cancelEdit() {
    setEditingUnitId(null);
    setFieldErrors({});
    setSubmitError(null);
    setForm({
      ...EMPTY_FORM,
      universityId: universities[0]?.id ?? "",
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setSubmitError(null);
    setSubmitSuccess(null);

    const schema = editingUnitId ? updateOrganizerUnitSchema : createOrganizerUnitSchema;
    const parsed = schema.safeParse(form);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!errors[key]) {
          errors[key] = issue.message;
        }
      }
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    try {
      if (editingUnitId) {
        await updateOrganizerUnit(editingUnitId, parsed.data);
        setSubmitSuccess("Đã gửi lại hồ sơ bổ sung. Trạng thái đã chuyển về Chờ duyệt.");
        setEditingUnitId(null);
      } else {
        await createOrganizerUnit(form);
        setSubmitSuccess("Đã gửi hồ sơ đăng ký đơn vị tổ chức. Trạng thái: Chờ duyệt.");
      }
      setForm({ ...EMPTY_FORM, universityId: universities[0]?.id ?? "" });
      await loadData();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setSubmitError(err.message);
      } else {
        setSubmitError("Không thể gửi hồ sơ. Vui lòng thử lại.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <LoadingSkeleton variant="card" count={2} />;
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-text">Đăng ký Đơn vị Tổ chức</h1>
          <p className="mt-1 text-sm text-muted">
            Gửi hồ sơ xác minh đơn vị để mở quyền tạo cuộc thi và mời thành viên Ban Tổ Chức.
          </p>
        </div>
        <Link className={actionStyles("secondary", "sm")} href="/organizer/competitions/new">
          Tạo cuộc thi mới
        </Link>
      </header>

      {loadError ? <ErrorAlert message={loadError} /> : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card
          headingLevel={2}
          title={editingUnitId ? "Bổ sung hồ sơ (NEEDS_INFO)" : "Thông tin đơn vị tổ chức"}
          className="p-6 lg:col-span-7"
        >
          {submitError ? <ErrorAlert className="mt-4" message={submitError} /> : null}
          {submitSuccess ? (
            <div
              role="status"
              className="mt-4 rounded-lg bg-success-subtle p-3 text-sm text-success"
            >
              {submitSuccess}
            </div>
          ) : null}

          <form
            className="mt-4 flex flex-col gap-4"
            onSubmit={(e) => void handleSubmit(e)}
            noValidate
          >
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-text" htmlFor="unit-university">
                Trường trực thuộc
              </label>
              <div className="relative">
                <select
                  id="unit-university"
                  className="min-h-touch w-full appearance-none rounded-lg border border-border-control bg-surface py-2 pl-3 pr-9 text-sm text-text"
                  value={form.universityId}
                  onChange={(e) => setForm((f) => ({ ...f, universityId: e.target.value }))}
                >
                  <option value="">-- Chọn trường --</option>
                  {universities.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.code})
                    </option>
                  ))}
                </select>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted"
                >
                  ▾
                </span>
              </div>
              {fieldErrors.universityId ? (
                <p className="text-xs text-danger">{fieldErrors.universityId}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-text" htmlFor="unit-type">
                Loại đơn vị
              </label>
              <div className="relative">
                <select
                  id="unit-type"
                  className="min-h-touch w-full appearance-none rounded-lg border border-border-control bg-surface py-2 pl-3 pr-9 text-sm text-text"
                  value={form.unitType}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, unitType: e.target.value as OrganizerUnitType }))
                  }
                >
                  {UNIT_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted"
                >
                  ▾
                </span>
              </div>
              {fieldErrors.unitType ? (
                <p className="text-xs text-danger">{fieldErrors.unitType}</p>
              ) : null}
            </div>

            <TextField
              label="Tên đơn vị tổ chức"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              error={fieldErrors.name}
              placeholder="Ví dụ: CLB Tin học DUT"
              required
            />

            <TextField
              label="Người phụ trách"
              value={form.contactName}
              onChange={(e) => setForm((f) => ({ ...f, contactName: e.target.value }))}
              error={fieldErrors.contactName}
              placeholder="Họ và tên đại diện"
              required
            />

            <TextField
              label="Email liên hệ"
              type="email"
              value={form.contactEmail}
              onChange={(e) => setForm((f) => ({ ...f, contactEmail: e.target.value }))}
              error={fieldErrors.contactEmail}
              placeholder="btc@dut.udn.vn"
              required
            />

            <TextField
              label="Liên kết minh chứng (HTTP/HTTPS)"
              type="url"
              value={form.evidenceUrl}
              onChange={(e) => setForm((f) => ({ ...f, evidenceUrl: e.target.value }))}
              error={fieldErrors.evidenceUrl}
              placeholder="https://drive.google.com/..."
              required
            />

            <div className="mt-2 flex items-center gap-3">
              <Button type="submit" loading={submitting}>
                {submitting
                  ? "Đang gửi..."
                  : editingUnitId
                    ? "Gửi lại hồ sơ bổ sung"
                    : "Gửi đăng ký đơn vị"}
              </Button>
              {editingUnitId ? (
                <Button type="button" variant="text" onClick={cancelEdit}>
                  Hủy chỉnh sửa
                </Button>
              ) : null}
            </div>
          </form>
        </Card>

        <div className="flex flex-col gap-4 lg:col-span-5">
          <h2 className="text-lg font-semibold text-text">Đơn vị của tôi</h2>
          {units.length === 0 ? (
            <EmptyState
              title="Chưa có đơn vị nào"
              description="Đăng ký đơn vị tổ chức ở biểu mẫu bên cạnh để bắt đầu."
            />
          ) : (
            units.map((unit) => (
              <Card
                key={unit.id}
                title={unit.name}
                className={`p-4 ${unit.status === "NEEDS_INFO" ? "border-warning bg-warning-subtle" : ""}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs text-muted">
                    Vai trò: {unit.role} · Loại: {unit.unitType}
                  </p>
                  <StatusBadge status={unit.status} />
                </div>

                {unit.reviewNote ? (
                  <p className="mt-2 rounded bg-surface-sunken p-2 text-xs text-text">
                    <strong>Ghi chú duyệt:</strong> {unit.reviewNote}
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap gap-2">
                  {unit.status === "NEEDS_INFO" ? (
                    <Button size="sm" variant="secondary" onClick={() => startEditNeedsInfo(unit)}>
                      Bổ sung hồ sơ
                    </Button>
                  ) : null}
                  <Link
                    className={actionStyles("text", "sm")}
                    href={`/organizer/units/${unit.id}/members`}
                  >
                    Thành viên BTC
                  </Link>
                </div>
              </Card>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
