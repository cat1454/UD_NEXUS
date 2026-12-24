"use client";
// Phần chung của trang Thành viên đơn vị (SC-22) và Ban tổ chức của cuộc thi (T-439): ô mời nằm gọn một
// hàng, bảng thành viên dùng DataTable, đổi vai trò ngay trên dòng và thu hồi đều qua hộp xác nhận. Lời
// mời đang chờ có hạn và còn bao lâu, gửi lại được (máy chủ thay lời mời cũ bằng lời mời mới 7 ngày);
// lời mời đã hết hạn mời lại được. Lỗi tải chỉ hiện khung lỗi kèm Thử lại.
import type { Route } from "next";
import Link from "next/link";
import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";

import { FeedbackNote } from "@/components/admin/feedback-note";
import {
  Button,
  ConfirmDialog,
  DataTable,
  ActionError,
  networkActionError,
  type ActionErrorValue,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  StatusBadge,
  TextField,
  type DataTableColumn,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import {
  ApiClientError,
  type OrganizerInvitationItem,
  type OrganizerMemberItem,
} from "@/lib/organizer/portal-client";
import {
  inviteOrganizerMemberSchema,
  type InviteOrganizerMemberInput,
  type OrganizerMemberRole,
} from "@/lib/organizer/portal-schemas";

import {
  MEMBER_ROLE_TEXT,
  formatVnDate,
  invitationExpiry,
  invitationStatusText,
  memberRoleText,
  reinvitableInvitationIds,
} from "./unit-labels";

export interface MembersData {
  readonly members: readonly OrganizerMemberItem[];
  readonly invitations: readonly OrganizerInvitationItem[];
  /** Máy chủ cho biết người xem có quản lý được không; thiếu thì dùng `viewerRole`. */
  readonly canManage?: boolean;
}

/** API của đơn vị hoặc của cuộc thi. Giữ nguyên tham chiếu giữa các lần vẽ (useMemo). */
export interface MembersApi {
  readonly load: () => Promise<MembersData>;
  readonly invite: (input: InviteOrganizerMemberInput) => Promise<unknown>;
  readonly changeRole: (userId: string, role: OrganizerMemberRole) => Promise<unknown>;
  readonly revoke: (userId: string) => Promise<unknown>;
}

export interface MembersCopy {
  readonly documentTitle: string;
  readonly backHref: Route;
  readonly backLabel: string;
  readonly heading: string;
  readonly intro: string;
  readonly caption: string;
  readonly inviteLocked: string;
  readonly roleConsequence: Readonly<Record<OrganizerMemberRole, string>>;
  readonly revokeConsequence: string;
}

interface RoleChange {
  readonly member: OrganizerMemberItem;
  readonly nextRole: OrganizerMemberRole;
}

const SELECT_CLASS =
  "min-h-touch w-full appearance-none rounded-md border border-border-control bg-surface py-2 pr-9 pl-3 text-base text-text transition-colors duration-(--duration-fast) hover:border-primary";

function errorMessage(err: unknown, fallback: string): ActionErrorValue {
  if (!(err instanceof ApiClientError)) return networkActionError(err) ?? { message: fallback };
  return { message: err.message, hint: err.hint, errorCode: err.code };
}

export function OrganizerMembersView({
  api,
  copy,
  currentUserId,
  viewerRole: knownViewerRole = null,
  unitApproved = true,
  notice,
}: {
  readonly api: MembersApi;
  readonly copy: MembersCopy;
  readonly currentUserId?: string;
  readonly viewerRole?: OrganizerMemberRole | null;
  readonly unitApproved?: boolean;
  /** Nhắc nhở theo dữ liệu vừa tải, hiện trên ô mời. */
  readonly notice?: (data: MembersData) => ReactNode;
}) {
  const [data, setData] = useState<MembersData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrganizerMemberRole>("COLLABORATOR");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);

  const [roleChange, setRoleChange] = useState<RoleChange | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<OrganizerMemberItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<ActionErrorValue | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [poppedUserId, setPoppedUserId] = useState<string | null>(null);

  const [resendingId, setResendingId] = useState<string | null>(null);
  const [invitationNotice, setInvitationNotice] = useState<string | null>(null);
  const [invitationError, setInvitationError] = useState<ActionErrorValue | null>(null);

  const ids = useId();
  const inviteRoleId = `${ids}-invite-role`;

  // Tải lần đầu và khi bấm Thử lại.
  // Khi khung trang còn khóa menu lúc chuyển trang (workspace-pending), metadata của trang chưa kịp
  // áp dụng nên tiêu đề tab có thể trống; đặt tạm để tab không mất tên (e2e organizer-portal SC-21).
  useEffect(() => {
    if (!document.title) document.title = copy.documentTitle;
  }, [copy.documentTitle]);

  useEffect(() => {
    let active = true;
    void api
      .load()
      .then((result) => {
        if (!active) return;
        setData(result);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : "Không tải được danh sách thành viên.");
      });
    return () => {
      active = false;
    };
  }, [api, reloadToken]);

  /** Làm mới sau thao tác mà không thay cả trang bằng khung xương. */
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      setData(await api.load());
    } catch {
      // Giữ dữ liệu đang có; thao tác đã thành công nên không báo lỗi tải lại.
    } finally {
      setRefreshing(false);
    }
  }, [api]);

  const viewerRole =
    knownViewerRole ??
    data?.members.find((member) => member.userId === currentUserId)?.role ??
    null;
  // Không biết vai trò (thiếu thông tin) thì vẫn hiện thao tác; máy chủ là nơi chặn cuối cùng.
  const canManage = data?.canManage ?? (viewerRole === null || viewerRole === "LEAD");

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInviteError(null);
    setInviteSuccess(null);

    const parsed = inviteOrganizerMemberSchema.safeParse({ email, role });
    if (!parsed.success) {
      setInviteError(parsed.error.issues[0]?.message ?? "Email chưa hợp lệ.");
      return;
    }

    setInviting(true);
    try {
      await api.invite(parsed.data);
      setInviteSuccess(
        `Đã gửi lời mời tới ${parsed.data.email} với vai trò ${memberRoleText(parsed.data.role)}. Lời mời có hiệu lực 7 ngày.`,
      );
      setEmail("");
      await refresh();
    } catch (err) {
      const { message, hint } = errorMessage(err, "Chưa gửi được lời mời. Vui lòng thử lại.");
      setInviteError(hint ? `${message} ${hint}` : message);
    } finally {
      setInviting(false);
    }
  }

  // Gửi lại / mời lại: tạo lời mời mới cùng email và vai trò; máy chủ hủy lời mời cũ còn hạn.
  async function handleResend(inv: OrganizerInvitationItem) {
    setResendingId(inv.invitationId);
    setInvitationError(null);
    setInvitationNotice(null);
    try {
      await api.invite({
        email: inv.email,
        role: inv.role ?? "COLLABORATOR",
      });
      setInvitationNotice(
        inv.status === "PENDING"
          ? `Đã gửi lại lời mời tới ${inv.email}. Đường dẫn cũ không dùng được nữa; lời mời mới có hiệu lực 7 ngày.`
          : `Đã mời lại ${inv.email}. Lời mời mới có hiệu lực 7 ngày.`,
      );
      await refresh();
    } catch (err) {
      setInvitationError(
        err instanceof ApiClientError && err.status === 409
          ? {
              message: `Chưa gửi lại được cho ${inv.email}: lời mời vừa được gửi trong một phút qua, hoặc người này đã là thành viên. Thử lại sau ít phút.`,
            }
          : errorMessage(err, "Chưa gửi lại được lời mời. Vui lòng thử lại."),
      );
    } finally {
      setResendingId(null);
    }
  }

  async function handleConfirmRoleChange() {
    if (roleChange === null) return;
    const { member, nextRole } = roleChange;
    setBusy(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await api.changeRole(member.userId, nextRole);
      setRoleChange(null);
      setPoppedUserId(member.userId);
      setActionSuccess(`${member.displayName} giờ là ${memberRoleText(nextRole)}.`);
      await refresh();
    } catch (err) {
      setRoleChange(null);
      setActionError(errorMessage(err, "Chưa đổi được vai trò. Vui lòng thử lại."));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmRevoke() {
    if (revokeTarget === null) return;
    const target = revokeTarget;
    setBusy(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await api.revoke(target.userId);
      setRevokeTarget(null);
      setActionSuccess(`Đã thu hồi quyền của ${target.displayName}.`);
      await refresh();
    } catch (err) {
      setRevokeTarget(null);
      setActionError(errorMessage(err, "Chưa thu hồi được quyền. Vui lòng thử lại."));
    } finally {
      setBusy(false);
    }
  }

  const memberColumns: readonly DataTableColumn<OrganizerMemberItem>[] = [
    {
      key: "member",
      header: "Thành viên",
      cell: (member) => (
        <span className="inline-flex flex-wrap items-center gap-x-1 font-medium break-words text-text md:min-h-touch">
          {member.displayName}
          {member.userId === currentUserId && (
            <span className="font-normal text-muted"> (bạn)</span>
          )}
        </span>
      ),
    },
    {
      key: "role",
      header: "Vai trò",
      cell: (member) => {
        const editable = canManage && unitApproved && member.userId !== currentUserId;
        const popped = member.userId === poppedUserId;
        if (!editable) {
          return (
            <span
              key={popped ? `${member.role}-pop` : member.role}
              className={cx("inline-flex items-center md:min-h-touch", popped && "ui-pop")}
            >
              {memberRoleText(member.role)}
            </span>
          );
        }
        return (
          <div
            key={popped ? `${member.role}-pop` : member.role}
            className={cx("relative w-44 max-w-full", popped && "ui-pop")}
          >
            <select
              aria-label={`Vai trò của ${member.displayName}`}
              className={SELECT_CLASS}
              value={member.role}
              onChange={(event) => {
                const nextRole = event.target.value as OrganizerMemberRole;
                if (nextRole === member.role) return;
                setActionError(null);
                setActionSuccess(null);
                setRoleChange({ member, nextRole });
              }}
            >
              <option value="LEAD">{MEMBER_ROLE_TEXT.LEAD}</option>
              <option value="COLLABORATOR">{MEMBER_ROLE_TEXT.COLLABORATOR}</option>
            </select>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"
            >
              ▾
            </span>
          </div>
        );
      },
    },
    {
      key: "joined",
      header: "Tham gia",
      cell: (member) => (
        <span className="inline-flex items-center text-sm text-muted tabular-nums md:min-h-touch">
          {formatVnDate(member.createdAt)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Thao tác",
      cell: (member) =>
        canManage && unitApproved && member.userId !== currentUserId ? (
          <Button
            className="md:my-1.5"
            size="sm"
            variant="danger-outline"
            onClick={() => {
              setActionError(null);
              setActionSuccess(null);
              setRevokeTarget(member);
            }}
          >
            Thu hồi<span className="sr-only"> quyền của {member.displayName}</span>
          </Button>
        ) : (
          <span className="inline-flex items-center text-sm text-muted md:min-h-touch">—</span>
        ),
    },
  ];

  const pendingInvitations = data?.invitations.filter((inv) => inv.status === "PENDING") ?? [];
  const pastInvitations = data?.invitations.filter((inv) => inv.status !== "PENDING") ?? [];
  const reinvitable = reinvitableInvitationIds(data?.invitations ?? []);
  const canInvite = canManage && unitApproved;

  function resendButton(inv: OrganizerInvitationItem, label: string) {
    const busyHere = resendingId === inv.invitationId;
    return (
      <Button
        size="sm"
        variant="secondary"
        loading={busyHere}
        disabledReason={resendingId !== null && !busyHere ? "Đang gửi lời mời khác" : undefined}
        onClick={() => void handleResend(inv)}
      >
        {busyHere ? "Đang gửi…" : label}
        <span className="sr-only"> cho {inv.email}</span>
      </Button>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <header className="ui-enter flex flex-col gap-2">
        <Link
          href={copy.backHref}
          className="inline-flex min-h-8 w-fit items-center gap-1 text-sm font-medium text-primary no-underline hover:text-primary-hover hover:underline pointer-coarse:min-h-touch"
        >
          <span aria-hidden="true">‹</span> {copy.backLabel}
        </Link>
        <h1 className="text-2xl font-semibold break-words text-text">{copy.heading}</h1>
        <p className="text-muted">{copy.intro}</p>
      </header>

      {loadError ? (
        <ErrorAlert
          title="Không tải được danh sách thành viên"
          message={loadError}
          onRetry={() => {
            setLoadError(null);
            setData(null);
            setReloadToken((n) => n + 1);
          }}
        />
      ) : data === null ? (
        <LoadingSkeleton variant="table" count={3} label="Đang tải thành viên" />
      ) : (
        <>
          {notice?.(data)}
          <section
            aria-labelledby={`${ids}-invite`}
            className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4 shadow-sm sm:p-5"
          >
            <h2 id={`${ids}-invite`} className="text-lg font-semibold text-text">
              Mời thêm người
            </h2>
            {!unitApproved ? (
              <p className="flex items-start gap-2 text-muted">
                <Icon name="lock" className="mt-1 shrink-0" />
                Đơn vị cần được Quản trị duyệt trước khi mời thành viên.
              </p>
            ) : !canManage ? (
              <p className="flex items-start gap-2 text-muted">
                <Icon name="lock" className="mt-1 shrink-0" />
                {copy.inviteLocked}
              </p>
            ) : (
              <>
                <form
                  className="flex flex-col gap-3 sm:flex-row sm:items-start"
                  onSubmit={(e) => void handleInvite(e)}
                  noValidate
                >
                  <TextField
                    className="sm:min-w-0 sm:flex-1"
                    label="Email"
                    type="email"
                    autoComplete="off"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (inviteError) setInviteError(null);
                    }}
                    error={inviteError ?? undefined}
                    placeholder="thanhvien@udn.vn"
                    required
                  />
                  <div className="flex flex-col gap-1 sm:w-48">
                    <label className="font-medium text-text" htmlFor={inviteRoleId}>
                      Vai trò
                    </label>
                    <div className="relative">
                      <select
                        id={inviteRoleId}
                        className={SELECT_CLASS}
                        value={role}
                        onChange={(e) => setRole(e.target.value as OrganizerMemberRole)}
                      >
                        <option value="COLLABORATOR">{MEMBER_ROLE_TEXT.COLLABORATOR}</option>
                        <option value="LEAD">{MEMBER_ROLE_TEXT.LEAD}</option>
                      </select>
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"
                      >
                        ▾
                      </span>
                    </div>
                  </div>
                  {/* Dòng trống cao bằng nhãn để nút thẳng hàng với ô nhập trên màn rộng. */}
                  <div className="flex flex-col gap-1 sm:w-40">
                    <span aria-hidden="true" className="hidden font-medium sm:block">
                      &nbsp;
                    </span>
                    <Button
                      type="submit"
                      loading={inviting}
                      disabledReason={
                        !inviting && email.trim() === "" ? "Nhập email để mời" : undefined
                      }
                    >
                      {inviting ? "Đang gửi…" : "Gửi lời mời"}
                    </Button>
                  </div>
                </form>
                {inviteSuccess && (
                  <FeedbackNote onDismiss={() => setInviteSuccess(null)}>
                    {inviteSuccess}
                  </FeedbackNote>
                )}
              </>
            )}
          </section>

          <section aria-labelledby={`${ids}-members`} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id={`${ids}-members`} className="text-lg font-semibold text-text">
                Thành viên ({data.members.length})
              </h2>
              {refreshing && (
                <p role="status" className="flex items-center gap-2 text-sm text-muted">
                  <Icon name="spinner" />
                  Đang cập nhật…
                </p>
              )}
            </div>
            {actionSuccess && (
              <FeedbackNote onDismiss={() => setActionSuccess(null)}>{actionSuccess}</FeedbackNote>
            )}
            <ActionError error={actionError} />
            <div className="ui-enter">
              <DataTable
                caption={copy.caption}
                hideCaption
                columns={memberColumns}
                rows={data.members}
                rowKey={(member) => member.userId}
                empty="Chưa có thành viên nào. Gửi lời mời ở trên để thêm người."
              />
            </div>
          </section>

          <section aria-labelledby={`${ids}-invitations`} className="flex flex-col gap-3">
            <h2 id={`${ids}-invitations`} className="text-lg font-semibold text-text">
              Lời mời đang chờ ({pendingInvitations.length})
            </h2>
            {invitationNotice && (
              <FeedbackNote onDismiss={() => setInvitationNotice(null)}>
                {invitationNotice}
              </FeedbackNote>
            )}
            <ActionError error={invitationError} />
            {pendingInvitations.length === 0 ? (
              <p className="text-muted">Không có lời mời nào đang chờ người nhận.</p>
            ) : (
              <ul className="ui-stagger flex flex-col gap-2">
                {pendingInvitations.map((inv) => {
                  const expiry = invitationExpiry(inv.expiresAt);
                  return (
                    <li
                      key={inv.invitationId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-3 shadow-sm"
                    >
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="font-medium break-all text-text">{inv.email}</span>
                        <span className="text-sm text-muted">{memberRoleText(inv.role)}</span>
                        <span
                          className={cx(
                            "flex items-start gap-1 text-sm",
                            expiry.soon ? "text-warning" : "text-muted",
                          )}
                        >
                          <Icon name="clock" className="mt-1 shrink-0" />
                          {expiry.text}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status="PENDING" label={invitationStatusText(inv.status)} />
                        {canInvite && resendButton(inv, "Gửi lại")}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {pastInvitations.length > 0 && (
              <details className="group rounded-md border border-border bg-surface">
                <summary className="flex min-h-touch cursor-pointer list-none items-center gap-2 px-3 font-medium text-text">
                  <span
                    aria-hidden="true"
                    className="text-muted transition-transform duration-(--duration-fast) group-open:rotate-90"
                  >
                    ›
                  </span>
                  Lời mời cũ ({pastInvitations.length})
                </summary>
                <ul className="flex flex-col gap-3 border-t border-border p-3">
                  {pastInvitations.map((inv) => (
                    <li
                      key={inv.invitationId}
                      className="flex flex-wrap items-center justify-between gap-2 text-sm"
                    >
                      <span className="min-w-0 break-all text-text">
                        {inv.email}
                        <span className="text-muted"> · {memberRoleText(inv.role)}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        <StatusBadge
                          status={inv.status === "REVOKED" ? "WITHDRAWN" : inv.status}
                          label={invitationStatusText(inv.status)}
                        />
                        {canInvite &&
                          reinvitable.has(inv.invitationId) &&
                          resendButton(inv, "Mời lại")}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        </>
      )}

      <ConfirmDialog
        open={roleChange !== null}
        title={
          roleChange
            ? `Đổi vai trò của ${roleChange.member.displayName} thành ${memberRoleText(roleChange.nextRole)}?`
            : ""
        }
        description={roleChange ? copy.roleConsequence[roleChange.nextRole] : ""}
        confirmLabel={
          roleChange ? `Đổi thành ${memberRoleText(roleChange.nextRole)}` : "Đổi vai trò"
        }
        loading={busy && roleChange !== null}
        onClose={() => setRoleChange(null)}
        onConfirm={() => void handleConfirmRoleChange()}
      />

      <ConfirmDialog
        open={revokeTarget !== null}
        title={revokeTarget ? `Thu hồi quyền của ${revokeTarget.displayName}?` : ""}
        description={copy.revokeConsequence}
        confirmLabel="Thu hồi quyền"
        confirmVariant="danger"
        icon="alert"
        loading={busy && revokeTarget !== null}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => void handleConfirmRevoke()}
      />
    </div>
  );
}
