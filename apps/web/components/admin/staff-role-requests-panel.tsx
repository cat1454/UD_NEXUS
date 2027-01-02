"use client";
// Yêu cầu vai trò Cán bộ, giảng viên đang chờ, đặt đầu trang Quyền hệ thống (API-216, API-217, ADR-57).
import { useEffect, useId, useState } from "react";

import { Button, Dialog, ErrorAlert } from "@/components/ui";
import { SYSTEM_ROLE_REASON_MAX_LENGTH } from "@/lib/admin/schemas";
import type { StaffRoleRequestItem } from "@/lib/admin/staff-role-requests/endpoints";
import { requestPortalJson, type ApiProblem, type PaginationMeta } from "@/lib/portal/api-client";
import { formatVietnamDateTime } from "@/lib/teams/view-models";

import { REASON_REQUIRED_HINT } from "./admin-units-model";

const REQUESTS_URL = "/api/v1/admin/staff-role-requests";
// Xử lý xong thì danh sách tải lại, nên chỉ cần trang đầu gồm các yêu cầu cũ nhất.
const PAGE_SIZE = 20;

type Decision = "APPROVE" | "REJECT";

interface ListState {
  readonly attempt: number;
  readonly items: readonly StaffRoleRequestItem[];
  readonly total: number;
  readonly error: ApiProblem | null;
}

export function StaffRoleRequestsPanel({
  onDecided,
}: {
  readonly onDecided: (text: string) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [list, setList] = useState<ListState | null>(null);
  const [selected, setSelected] = useState<{
    readonly item: StaffRoleRequestItem;
    readonly decision: Decision;
  } | null>(null);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<ApiProblem | null>(null);
  const reasonId = useId();
  const headingId = useId();

  useEffect(() => {
    let active = true;
    void requestPortalJson<{
      data: readonly StaffRoleRequestItem[];
      meta: PaginationMeta;
    }>(`${REQUESTS_URL}?page=1&size=${PAGE_SIZE}`).then((res) => {
      if (!active) return;
      setList(
        res.ok
          ? { attempt, items: res.data.data, total: res.data.meta.total, error: null }
          : { attempt, items: [], total: 0, error: res.problem },
      );
    });
    return () => {
      active = false;
    };
  }, [attempt]);

  function open(item: StaffRoleRequestItem, decision: Decision) {
    setSelected({ item, decision });
    setReason("");
    setActionError(null);
  }

  async function submit() {
    if (selected === null || reason.trim() === "" || submitting) return;
    setSubmitting(true);
    setActionError(null);
    const res = await requestPortalJson<StaffRoleRequestItem>(
      `${REQUESTS_URL}/${selected.item.id}`,
      { method: "PATCH", body: { decision: selected.decision, reason: reason.trim() } },
    ).finally(() => setSubmitting(false));
    if (!res.ok) {
      setActionError(res.problem);
      return;
    }
    const { fullName } = selected.item.user;
    onDecided(
      selected.decision === "APPROVE"
        ? `${fullName} giờ là Cán bộ, giảng viên.`
        : `Đã từ chối yêu cầu của ${fullName}.`,
    );
    setSelected(null);
    setAttempt((n) => n + 1);
  }

  // Phần phụ của trang: chưa tải xong hoặc không có yêu cầu thì không chiếm chỗ.
  if (list === null || (list.error === null && list.items.length === 0)) return null;

  const isApprove = selected?.decision === "APPROVE";
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 shadow-sm"
    >
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold text-text">
          Yêu cầu làm giảng viên{list.total > 0 ? ` (${list.total})` : ""}
        </h2>
        <p className="text-sm text-muted">
          Email trường của những người này không cho biết họ là giảng viên hay sinh viên. Đối chiếu
          trước khi duyệt.
        </p>
      </div>
      {list.error ? (
        <ErrorAlert
          title="Không tải được yêu cầu làm giảng viên"
          message={list.error.message}
          hint={list.error.hint}
          correlationId={list.error.correlationId}
          onRetry={() => setAttempt((n) => n + 1)}
        />
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {list.items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
            >
              <div className="min-w-0">
                <p className="font-medium break-words text-text">{item.user.fullName}</p>
                {item.user.schoolEmail ? (
                  <p className="text-sm break-all text-text">
                    Email trường đã xác minh: {item.user.schoolEmail}
                  </p>
                ) : (
                  <>
                    <p className="text-sm break-all text-text">{item.user.email}</p>
                    <p className="text-sm text-warning-strong">Chưa có email trường đã xác minh.</p>
                  </>
                )}
                <p className="text-sm text-muted">
                  {item.user.university?.name ?? "Chưa khai báo trường"} · Gửi lúc{" "}
                  {formatVietnamDateTime(item.createdAt)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => open(item, "APPROVE")}>
                  Duyệt<span className="sr-only"> {item.user.fullName}</span>
                </Button>
                <Button size="sm" variant="secondary" onClick={() => open(item, "REJECT")}>
                  Từ chối<span className="sr-only"> {item.user.fullName}</span>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={selected !== null}
        onClose={() => {
          if (!submitting) setSelected(null);
        }}
        title={
          selected
            ? isApprove
              ? `Duyệt ${selected.item.user.fullName} làm giảng viên?`
              : `Từ chối yêu cầu của ${selected.item.user.fullName}?`
            : ""
        }
        description={selected?.item.user.schoolEmail ?? undefined}
        footer={
          <>
            <Button
              variant="secondary"
              disabledReason={submitting ? "Đang xử lý yêu cầu" : undefined}
              onClick={() => setSelected(null)}
            >
              Hủy
            </Button>
            <Button
              variant={isApprove ? "primary" : "danger"}
              loading={submitting}
              disabledReason={submitting || reason.trim() !== "" ? undefined : REASON_REQUIRED_HINT}
              onClick={() => void submit()}
            >
              {isApprove ? "Duyệt làm giảng viên" : "Từ chối yêu cầu"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {actionError && (
            <ErrorAlert
              message={actionError.message}
              hint={actionError.hint}
              correlationId={actionError.correlationId}
            />
          )}
          <div className="flex flex-col gap-1">
            <label htmlFor={reasonId} className="font-medium text-text">
              Lý do <span className="text-danger">*</span>
            </label>
            <textarea
              id={reasonId}
              rows={3}
              required
              maxLength={SYSTEM_ROLE_REASON_MAX_LENGTH}
              disabled={submitting}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className="w-full rounded-md border border-border-control bg-surface p-3 text-base text-text"
            />
            <p className="text-sm text-muted">
              {isApprove
                ? "Lý do được ghi vào nhật ký hệ thống."
                : "Người gửi sẽ đọc được lý do này."}
            </p>
          </div>
        </div>
      </Dialog>
    </section>
  );
}
