"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  LoadingSkeleton,
  StatusBadge,
  TextField,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import {
  ApiClientError,
  inviteOrganizerMember,
  listOrganizerMembers,
  revokeOrganizerMember,
  updateOrganizerMemberRole,
  type OrganizerInvitationItem,
  type OrganizerMemberItem,
} from "@/lib/organizer/portal-client";
import {
  inviteOrganizerMemberSchema,
  type OrganizerMemberRole,
} from "@/lib/organizer/portal-schemas";

export function UnitMembersView({ unitId }: { unitId: string }) {
  const [members, setMembers] = useState<OrganizerMemberItem[]>([]);
  const [invitations, setInvitations] = useState<OrganizerInvitationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrganizerMemberRole>("COLLABORATOR");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState<OrganizerMemberItem | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listOrganizerMembers(unitId);
      setMembers(data.members);
      setInvitations(data.invitations);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải danh sách thành viên.");
    } finally {
      setLoading(false);
    }
  }, [unitId]);

  useEffect(() => {
    if (!document.title) {
      document.title = "Thành viên Ban Tổ Chức · UD_NEXUS";
    }
  }, []);

  useEffect(() => {
    let active = true;
    void listOrganizerMembers(unitId)
      .then((data) => {
        if (!active) return;
        setMembers(data.members);
        setInvitations(data.invitations);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Không thể tải danh sách thành viên.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [unitId]);

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInviteError(null);
    setInviteSuccess(null);

    const parsed = inviteOrganizerMemberSchema.safeParse({ email, role });
    if (!parsed.success) {
      setInviteError(parsed.error.issues[0]?.message ?? "Dữ liệu mời không hợp lệ.");
      return;
    }

    setInviting(true);
    try {
      await inviteOrganizerMember(unitId, parsed.data);
      setInviteSuccess(`Đã gửi lời mời tới ${parsed.data.email} (hiệu lực 7 ngày).`);
      setEmail("");
      await loadMembers();
    } catch (err) {
      setInviteError(
        err instanceof ApiClientError ? err.message : "Không thể gửi lời mời thành viên.",
      );
    } finally {
      setInviting(false);
    }
  }

  async function handleRoleChange(userId: string, nextRole: OrganizerMemberRole) {
    setBusyUserId(userId);
    setError(null);
    try {
      await updateOrganizerMemberRole(unitId, userId, nextRole);
      await loadMembers();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể đổi vai trò.");
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget) return;
    setBusyUserId(revokeTarget.userId);
    setError(null);
    try {
      await revokeOrganizerMember(unitId, revokeTarget.userId);
      setRevokeTarget(null);
      await loadMembers();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không thể thu hồi thành viên.");
    } finally {
      setBusyUserId(null);
    }
  }

  if (loading) {
    return <LoadingSkeleton variant="table" count={3} />;
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-text">Thành viên Ban Tổ Chức</h1>
          <p className="mt-1 text-sm text-muted">
            Quản lý vai trò Chủ trì (LEAD) / Cộng tác viên (COLLABORATOR) và lời mời BTC.
          </p>
        </div>
        <Link className={actionStyles("secondary", "sm")} href="/organizer/units/new">
          Quay lại đơn vị
        </Link>
      </header>

      {error ? <ErrorAlert message={error} /> : null}

      <Card headingLevel={2} title="Mời thành viên BTC" className="p-6">
        {inviteError ? <ErrorAlert className="mt-3" message={inviteError} /> : null}
        {inviteSuccess ? (
          <div role="status" className="mt-3 rounded-lg bg-success-subtle p-3 text-sm text-success">
            {inviteSuccess}
          </div>
        ) : null}

        <form
          className="mt-4 flex flex-wrap items-end gap-4"
          onSubmit={(e) => void handleInvite(e)}
          noValidate
        >
          <div className="min-w-[260px] flex-1">
            <TextField
              label="Email thành viên"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="thanhvien@udn.vn"
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-text" htmlFor="invite-role">
              Vai trò
            </label>
            <div className="relative">
              <select
                id="invite-role"
                className="min-h-touch w-full appearance-none rounded-lg border border-border-control bg-surface py-2 pl-3 pr-9 text-sm text-text"
                value={role}
                onChange={(e) => setRole(e.target.value as OrganizerMemberRole)}
              >
                <option value="COLLABORATOR">Cộng tác viên (COLLABORATOR)</option>
                <option value="LEAD">Chủ trì (LEAD)</option>
              </select>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted"
              >
                ▾
              </span>
            </div>
          </div>
          <Button type="submit" loading={inviting}>
            {inviting ? "Đang gửi..." : "Gửi lời mời"}
          </Button>
        </form>
      </Card>

      <Card headingLevel={2} title="Danh sách thành viên" className="p-6">
        {members.length === 0 ? (
          <EmptyState
            className="mt-4"
            title="Chưa có thành viên"
            description="Hãy gửi lời mời qua email ở biểu mẫu phía trên."
          />
        ) : (
          <div
            className="mt-4 overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label="Bảng thành viên Ban Tổ Chức"
          >
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted">
                  <th className="py-2 pr-4">Thành viên</th>
                  <th className="py-2 pr-4">Vai trò</th>
                  <th className="py-2 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.userId} className="border-b border-border">
                    <td className="py-3 pr-4 font-medium text-text">{member.displayName}</td>
                    <td className="py-3 pr-4">
                      <select
                        aria-label={`Vai trò của ${member.displayName}`}
                        className="min-h-touch rounded border border-border-control bg-surface px-2 py-1 text-sm text-text"
                        value={member.role}
                        disabled={busyUserId === member.userId}
                        onChange={(e) =>
                          void handleRoleChange(
                            member.userId,
                            e.target.value as OrganizerMemberRole,
                          )
                        }
                      >
                        <option value="LEAD">LEAD</option>
                        <option value="COLLABORATOR">COLLABORATOR</option>
                      </select>
                    </td>
                    <td className="py-3 text-right">
                      <Button
                        size="sm"
                        variant="danger"
                        loading={busyUserId === member.userId}
                        onClick={() => setRevokeTarget(member)}
                      >
                        Thu hồi
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card headingLevel={2} title="Lời mời đang chờ / hết hạn" className="p-6">
        {invitations.length === 0 ? (
          <EmptyState
            className="mt-4"
            title="Không có lời mời nào"
            description="Các lời mời đã gửi sẽ hiển thị tại đây."
          />
        ) : (
          <div className="mt-4 flex flex-col gap-2">
            {invitations.map((inv) => (
              <div
                key={inv.invitationId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
              >
                <div>
                  <span className="font-medium text-text">{inv.email}</span>
                  <span className="ml-2 text-xs text-muted">
                    Vai trò: {inv.role ?? "COLLABORATOR"}
                  </span>
                </div>
                <StatusBadge status={inv.status} />
              </div>
            ))}
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Thu hồi thành viên Ban Tổ Chức"
        description={`Bạn có chắc muốn thu hồi quyền của ${revokeTarget?.displayName ?? "thành viên này"}?`}
        confirmLabel="Thu hồi thành viên"
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => void handleConfirmRevoke()}
      />
    </div>
  );
}
