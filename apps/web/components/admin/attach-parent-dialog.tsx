"use client";
// Quản trị gắn đơn vị quản lý trực tiếp cho đơn vị đăng ký trước khi có cây đơn vị (API-198, T-433).
// Chỉ gắn được một lần (ADR-44) nên hộp thoại nói rõ hậu quả trước khi bấm.
import { useState } from "react";

import { ParentUnitField } from "@/components/organizer/parent-unit-field";
import { Button, Dialog, ErrorAlert } from "@/components/ui";
import type { OrganizerUnitType } from "@/lib/organizer/portal-schemas";
import { requestPortalJson, type ApiProblem } from "@/lib/portal/api-client";

export interface AttachParentTarget {
  readonly id: string;
  readonly name: string;
  readonly unitType: OrganizerUnitType;
  readonly universityId: string | null;
}

export function AttachParentDialog({
  unit,
  onClose,
  onAttached,
}: {
  readonly unit: AttachParentTarget;
  readonly onClose: () => void;
  readonly onAttached: (parentName: string) => void;
}) {
  const [parentUnitId, setParentUnitId] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<ApiProblem | null>(null);

  async function attach() {
    setSaving(true);
    setProblem(null);
    const result = await requestPortalJson<{ readonly parentUnit: { readonly name: string } }>(
      `/api/v1/admin/organizer-units/${unit.id}/parent`,
      { method: "PUT", body: { parentUnitId } },
    );
    setSaving(false);
    if (result.ok) onAttached(result.data.parentUnit.name);
    else setProblem(result.problem);
  }

  return (
    <Dialog
      open
      onClose={onClose}
      closeDisabled={saving}
      showCloseButton={false}
      className="max-w-md"
      title={`Gắn đơn vị quản lý cho ${unit.name}?`}
      description="Đơn vị quản lý sẽ duyệt hồ sơ, xem cuộc thi và thống kê của đơn vị này. Chỉ gắn được một lần, chưa đổi lại được."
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
            loading={saving}
            disabledReason={
              parentUnitId === "" && !saving ? "Chọn đơn vị quản lý trước" : undefined
            }
            onClick={() => void attach()}
          >
            Gắn đơn vị quản lý
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {problem && <ErrorAlert message={problem.message} hint={problem.hint} />}
        <ParentUnitField
          label="Đơn vị quản lý trực tiếp"
          unitType={unit.unitType}
          universityId={unit.universityId}
          value={parentUnitId}
          onChange={setParentUnitId}
          excludeUnitId={unit.id}
          hints={ATTACH_HINTS}
        />
      </div>
    </Dialog>
  );
}

const ATTACH_HINTS = {
  failed: "Chưa tải được danh sách. Đóng hộp thoại rồi mở lại.",
  empty: "Chưa có đơn vị quản lý phù hợp nào được duyệt.",
  ready: "Chỉ gồm đơn vị đã duyệt, đúng nhánh và đúng trường.",
};
