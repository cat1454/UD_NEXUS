"use client";
// Tab Hồ sơ đơn vị của trang Thẩm định (SC-36, ADR-55). Quản trị cấp đơn vị, mời Chủ trì, gắn cấp trên cho
// hồ sơ cũ, tạm dừng và mở lại; hồ sơ đang chờ chỉ để theo dõi vì cấp trên trực tiếp mới duyệt.
import { useState } from "react";

import {
  formatVnDateTime,
  pendingReviewText,
  unitStatusText,
  unitTypeText,
} from "@/components/organizer/unit-labels";
import { PaginationControls } from "@/components/portal/pagination-controls";
import {
  Button,
  DataTable,
  EmptyState,
  ErrorAlert,
  LoadingSkeleton,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import type { OrganizerUnitType } from "@/lib/organizer/portal-schemas";
import {
  choiceParam,
  pageParam,
  parseChoiceParam,
  parseIdParam,
  parsePageParam,
  replaceUrlParams,
} from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import { GrantUnitDialog, InviteLeadDialog, SuspensionDialog } from "./admin-unit-dialogs";
import {
  NO_PARENT_TEXT,
  UNIT_STATUS_FILTERS,
  buildUnitsUrl,
  canAttachParentUnit,
  leadInvitationText,
  unitsEmptyCopy,
  withUnitCounts,
  type UnitStatusCounts,
  type UnitStatusFilter,
} from "./admin-units-model";
import { AttachParentDialog } from "./attach-parent-dialog";
import { FeedbackNote } from "./feedback-note";
import { FilterChips } from "./filter-chips";
import { RefreshingRegion } from "./refreshing-region";
import { UniversityFilter, type UniversitySummary } from "./university-filter";
import { usePagedList } from "./use-paged-list";

interface AdminOrganizerUnitItem {
  readonly id: string;
  readonly universityId: string | null;
  readonly university: { readonly name: string };
  readonly parentUnit: { readonly id: string; readonly name: string } | null;
  readonly name: string;
  readonly unitType: OrganizerUnitType;
  readonly contactName: string;
  readonly contactEmail: string;
  readonly evidenceUrl: string | null;
  readonly status: "PENDING" | "NEEDS_INFO" | "APPROVED" | "REJECTED";
  readonly reviewNote: string | null;
  readonly reviewedAt: string | null;
  readonly submittedAt: string;
  readonly autoApproveAt: string | null;
  readonly suspendedAt: string | null;
  readonly suspendedReason: string | null;
  readonly hasLead: boolean;
  readonly leadInvitation: {
    readonly email: string;
    readonly status: "PENDING" | "ACCEPTED" | "EXPIRED" | "REVOKED";
    readonly expiresAt: string;
  } | null;
}

type UnitAction = "ATTACH" | "INVITE" | "SUSPENSION";
interface OpenDialog {
  readonly action: UnitAction;
  readonly unit: AdminOrganizerUnitItem;
}
interface CellProps {
  readonly unit: AdminOrganizerUnitItem;
  readonly onOpen: (dialog: OpenDialog) => void;
}

const UNIT_STATUSES = UNIT_STATUS_FILTERS.map((option) => option.value);
const DEFAULT_UNIT_STATUS: UnitStatusFilter = "PENDING";
const setUnitPage = (page: number) => replaceUrlParams({ unitPage: pageParam(page) });

const isMissingLead = (unit: AdminOrganizerUnitItem) => unit.status === "APPROVED" && !unit.hasLead;

function UnitNameCell({ unit, onOpen }: CellProps) {
  return (
    <div className="flex max-w-72 min-w-0 flex-col gap-1">
      <span className="font-medium break-words text-text">{unit.name}</span>
      <span className="text-sm text-muted">
        {unitTypeText(unit.unitType)} · {unit.university.name}
      </span>
      {unit.parentUnit && (
        <span className="text-sm break-words text-muted">Trực thuộc {unit.parentUnit.name}</span>
      )}
      {unit.parentUnit === null && canAttachParentUnit(unit) && (
        <Button
          size="sm"
          variant="text"
          className="-ml-3 w-fit"
          onClick={() => onOpen({ action: "ATTACH", unit })}
        >
          Gắn đơn vị quản lý<span className="sr-only"> cho {unit.name}</span>
        </Button>
      )}
    </div>
  );
}

function ContactCell({ unit }: { readonly unit: AdminOrganizerUnitItem }) {
  return (
    <div className="flex min-w-48 flex-col gap-1 text-sm">
      <span className="text-text">{unit.contactName}</span>
      <span className="text-muted [overflow-wrap:anywhere]">{unit.contactEmail}</span>
      {unit.evidenceUrl && (
        <a
          href={unit.evidenceUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-8 w-fit items-center gap-1 whitespace-nowrap text-primary underline underline-offset-2 hover:text-primary-hover pointer-coarse:min-h-touch"
        >
          Xem minh chứng
          <span className="sr-only"> (mở tab mới)</span>
        </a>
      )}
      {isMissingLead(unit) && (
        <span className="[overflow-wrap:anywhere] text-text">
          {leadInvitationText(unit.leadInvitation)}
        </span>
      )}
    </div>
  );
}

function StatusCell({ unit }: { readonly unit: AdminOrganizerUnitItem }) {
  return (
    <div className="flex max-w-80 flex-col gap-1 text-sm break-words text-muted">
      <span className="w-fit">
        <StatusBadge status={unit.status} label={unitStatusText(unit.status)} />
      </span>
      {unit.suspendedAt && (
        <>
          <span className="w-fit">
            <StatusBadge status="SUSPENDED" label="Đang tạm dừng" />
          </span>
          <span>
            Từ {formatVnDateTime(unit.suspendedAt)}. Lý do: {unit.suspendedReason}
          </span>
        </>
      )}
      {unit.status === "PENDING" ? (
        <span>{pendingReviewText(unit, NO_PARENT_TEXT)}</span>
      ) : (
        unit.reviewNote && <span>Ghi chú: {unit.reviewNote}</span>
      )}
    </div>
  );
}

function ActionsCell({ unit, onOpen }: CellProps) {
  if (unit.status !== "APPROVED")
    return (
      <span className="text-sm text-muted">
        {unit.status === "PENDING" && "Đơn vị quản lý duyệt"}
        {unit.status === "NEEDS_INFO" && "Chờ đơn vị gửi lại hồ sơ"}
        {unit.status === "REJECTED" && `Xử lý lúc ${formatVnDateTime(unit.reviewedAt)}`}
      </span>
    );
  return (
    <div className="flex flex-wrap gap-2">
      {isMissingLead(unit) && (
        <Button size="sm" variant="secondary" onClick={() => onOpen({ action: "INVITE", unit })}>
          {unit.leadInvitation === null ? "Mời Chủ trì" : "Gửi lại hoặc đổi email"}
          <span className="sr-only"> {unit.name}</span>
        </Button>
      )}
      <Button
        size="sm"
        className="whitespace-nowrap"
        variant={unit.suspendedAt === null ? "danger-outline" : "primary"}
        onClick={() => onOpen({ action: "SUSPENSION", unit })}
      >
        {unit.suspendedAt === null ? "Tạm dừng" : "Mở lại"}
        <span className="sr-only"> {unit.name}</span>
      </Button>
    </div>
  );
}

function unitColumns(
  onOpen: CellProps["onOpen"],
): readonly DataTableColumn<AdminOrganizerUnitItem>[] {
  return [
    {
      key: "name",
      header: "Đơn vị",
      cell: (unit) => <UnitNameCell unit={unit} onOpen={onOpen} />,
    },
    { key: "contact", header: "Người đại diện", cell: (unit) => <ContactCell unit={unit} /> },
    {
      key: "submittedAt",
      header: "Gửi lúc",
      cell: (unit) => (
        <span className="text-sm whitespace-nowrap text-muted tabular-nums">
          {formatVnDateTime(unit.submittedAt)}
        </span>
      ),
    },
    { key: "status", header: "Trạng thái", cell: (unit) => <StatusCell unit={unit} /> },
    {
      key: "actions",
      header: "Thao tác",
      cell: (unit) => <ActionsCell unit={unit} onOpen={onOpen} />,
    },
  ];
}

function UnitActionDialog({
  dialog,
  onClose,
  onDone,
}: {
  readonly dialog: OpenDialog;
  readonly onClose: () => void;
  readonly onDone: (message: string) => void;
}) {
  const { action, unit } = dialog;
  if (action === "INVITE")
    return <InviteLeadDialog unit={unit} onClose={onClose} onInvited={onDone} />;
  if (action === "SUSPENSION")
    return <SuspensionDialog unit={unit} onClose={onClose} onSaved={onDone} />;
  return (
    <AttachParentDialog
      unit={unit}
      onClose={onClose}
      onAttached={(parentName) => onDone(`${unit.name} giờ trực thuộc ${parentName}.`)}
    />
  );
}

export function AdminOrganizerUnitsPanel({
  universities,
  counts,
  onChanged,
}: {
  readonly universities: readonly UniversitySummary[];
  readonly counts: UnitStatusCounts;
  /** Vừa thay đổi một đơn vị; khung trang tải lại số đếm. */
  readonly onChanged: () => void;
}) {
  const param = useUrlParams();
  const status = parseChoiceParam(param("unitStatus"), UNIT_STATUSES, DEFAULT_UNIT_STATUS);
  const universityId = parseIdParam(param("unitUniversity"));
  const page = parsePageParam(param("unitPage"));
  const list = usePagedList<AdminOrganizerUnitItem>(
    buildUnitsUrl({ page, status, universityId }),
    setUnitPage,
  );
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [isGranting, setIsGranting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  function openDialog(next: OpenDialog) {
    setFeedback(null);
    setDialog(next);
  }

  function filterBy(next: { readonly status?: UnitStatusFilter; readonly universityId?: string }) {
    replaceUrlParams({
      unitStatus: choiceParam(next.status ?? status, DEFAULT_UNIT_STATUS),
      unitUniversity: next.universityId ?? universityId,
      unitPage: "",
    });
  }

  function finish(message: string) {
    setDialog(null);
    setIsGranting(false);
    setFeedback(message);
    list.reload();
    onChanged();
  }

  const empty = unitsEmptyCopy(status, universityId !== "");
  return (
    <>
      <div className="flex justify-end">
        <Button
          onClick={() => {
            setFeedback(null);
            setIsGranting(true);
          }}
        >
          Cấp đơn vị
        </Button>
      </div>
      <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 shadow-sm lg:flex-row lg:items-end lg:justify-between">
        <FilterChips
          legend="Trạng thái hồ sơ"
          options={withUnitCounts(counts)}
          value={status}
          onChange={(value) => {
            setFeedback(null);
            filterBy({ status: value });
          }}
        />
        <UniversityFilter
          universities={universities}
          value={universityId}
          onChange={(value) => {
            setFeedback(null);
            filterBy({ universityId: value });
          }}
        />
      </div>

      {feedback && <FeedbackNote onDismiss={() => setFeedback(null)}>{feedback}</FeedbackNote>}

      {list.error && !list.loading ? (
        <ErrorAlert
          title="Không tải được danh sách hồ sơ"
          message={list.error.message}
          hint={list.error.hint}
          correlationId={list.error.correlationId}
          onRetry={list.reload}
        />
      ) : !list.loaded ? (
        <LoadingSkeleton variant="table" count={4} label="Đang tải hồ sơ đơn vị" />
      ) : (
        <RefreshingRegion refreshing={list.loading} label="Đang cập nhật danh sách…">
          {list.items.length === 0 ? (
            <EmptyState
              headingLevel={2}
              className="ui-enter"
              icon={status === "PENDING" ? "check" : "inbox"}
              title={empty.title}
              description={empty.description}
              action={
                status !== "" || universityId !== "" ? (
                  <Button
                    variant="secondary"
                    onClick={() => filterBy({ status: "", universityId: "" })}
                  >
                    Xem tất cả hồ sơ
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="ui-enter">
              <DataTable
                caption="Hồ sơ đơn vị tổ chức"
                hideCaption
                columns={unitColumns(openDialog)}
                rows={list.items}
                rowKey={(unit) => unit.id}
              />
            </div>
          )}
        </RefreshingRegion>
      )}
      {!list.error && list.meta && (
        <PaginationControls
          meta={list.meta}
          ariaLabel="Phân trang hồ sơ đơn vị tổ chức"
          itemLabel="hồ sơ"
          loading={list.loading}
          onPageChange={setUnitPage}
        />
      )}

      {isGranting && (
        <GrantUnitDialog
          universities={universities}
          onClose={() => setIsGranting(false)}
          onGranted={(message) => {
            finish(message);
            // Đơn vị vừa cấp có hiệu lực ngay nên nằm ở nhóm Đã duyệt, không nằm ở hàng chờ.
            filterBy({ status: "APPROVED", universityId: "" });
          }}
        />
      )}
      {dialog && (
        <UnitActionDialog dialog={dialog} onClose={() => setDialog(null)} onDone={finish} />
      )}
    </>
  );
}
