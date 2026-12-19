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
    <div className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-ink-900">Thành viên Ban Tổ Chức (SC-22)</h1>
          <p className="mt-1 text-sm text-ink-600">
            Quản lý vai trò Chủ trì (LEAD) / Cộng tác viên (COLLABORATOR) và lời mời BTC.
          </p>
        </div>
        <Link href="/organizer/units/new">
          <Button variant="secondary" size="sm">
            Quay lại đơn vị
          </Button>
        </Link>
      </header>

      {error ? <ErrorAlert message={error} /> : null}

      <Card title="Mời thành viên BTC" className="p-6">
        {inviteError ? <ErrorAlert className="mt-3" message={inviteError} /> : null}
        {inviteSuccess ? (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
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
            <label className="text-sm font-medium text-ink-800" htmlFor="invite-role">
              Vai trò
            </label>
            <div className="relative">
              <select
                id="invite-role"
                className="w-full appearance-none rounded-lg border border-ink-200 bg-white py-2 pl-3 pr-9 text-sm text-ink-900"
                value={role}
                onChange={(e) => setRole(e.target.value as OrganizerMemberRole)}
              >
                <option value="COLLABORATOR">Cộng tác viên (COLLABORATOR)</option>
                <option value="LEAD">Chủ trì (LEAD)</option>
              </select>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-500"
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

      <Card title="Danh sách thành viên" className="p-6">
        {members.length === 0 ? (
          <EmptyState
            className="mt-4"
            title="Chưa có thành viên"
            description="Hãy gửi lời mời qua email ở biểu mẫu phía trên."
          />
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-ink-200 text-ink-600">
                  <th className="py-2 pr-4">Thành viên</th>
                  <th className="py-2 pr-4">Vai trò</th>
                  <th className="py-2 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.userId} className="border-b border-ink-100">
                    <td className="py-3 pr-4 font-medium text-ink-900">{member.displayName}</td>
                    <td className="py-3 pr-4">
                      <select
                        aria-label={`Vai trò của ${member.displayName}`}
                        className="rounded border border-ink-200 bg-white px-2 py-1 text-sm"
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

      <Card title="Lời mời đang chờ / hết hạn" className="p-6">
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
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ink-100 p-3 text-sm"
              >
                <div>
                  <span className="font-medium text-ink-900">{inv.email}</span>
                  <span className="ml-2 text-xs text-ink-500">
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
