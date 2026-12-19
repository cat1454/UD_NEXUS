"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, Card, ErrorAlert, LoadingSkeleton } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import {
  acceptInvitation,
  ApiClientError,
  previewInvitation,
  type InvitationPreview,
} from "@/lib/organizer/portal-client";
import { invitationTokenSchema } from "@/lib/organizer/portal-schemas";

const KIND_LABELS: Record<InvitationPreview["kind"], string> = {
  ORGANIZER_MEMBER: "Thành viên Ban Tổ Chức",
  JUDGE: "Giám khảo",
  MENTOR: "Cố vấn chuyên môn",
};

export function InvitationAcceptView({ token }: { token: string }) {
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [accepted, setAccepted] = useState(false);

  useEffect(() => {
    if (!document.title) {
      document.title = "Nhận lời mời · UD_NEXUS";
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      const parsed = invitationTokenSchema.safeParse(token);
      if (!parsed.success) {
        if (active) {
          setError("Liên kết lời mời không hợp lệ hoặc đã hết hạn.");
          setLoading(false);
        }
        return;
      }

      try {
        const data = await previewInvitation(parsed.data);
        if (active) {
          setPreview(data);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof ApiClientError
              ? "Lời mời không tồn tại, đã được sử dụng hoặc đã hết hạn. Vui lòng liên hệ Ban Tổ Chức để xin lời mời mới."
              : "Không thể tải thông tin lời mời.",
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [token]);

  async function handleAccept() {
    setAccepting(true);
    setError(null);
    setRequiresLogin(false);
    try {
      await acceptInvitation(token);
      setAccepted(true);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setRequiresLogin(true);
        setError("Bạn cần đăng nhập trước khi chấp nhận lời mời.");
      } else if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError("Không thể chấp nhận lời mời. Vui lòng thử lại.");
      }
    } finally {
      setAccepting(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-md p-4">
        <LoadingSkeleton variant="card" count={1} />
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center gap-4 p-4">
      <h1 className="text-2xl font-semibold text-text">Lời mời tham gia</h1>
      <Card headingLevel={2} title="Thông tin lời mời" className="p-6">
        {error ? <ErrorAlert className="mt-2" message={error} /> : null}

        {accepted ? (
          <div className="mt-4 flex flex-col gap-4">
            <div role="status" className="rounded-lg bg-success-subtle p-4 text-sm text-success">
              Bạn đã chấp nhận lời mời thành công.
            </div>
            <Link className={`${actionStyles("primary")} w-full`} href="/organizer/units/new">
              Đi tới cổng Ban Tổ Chức
            </Link>
          </div>
        ) : preview ? (
          <div className="mt-4 flex flex-col gap-4">
            <div className="rounded-lg bg-surface-sunken p-4 text-sm text-text">
              <p>
                <strong>Vai trò:</strong> {KIND_LABELS[preview.kind]}
              </p>
              <p className="mt-1">
                <strong>Đơn vị / Cuộc thi:</strong> {preview.targetName}
              </p>
              <p className="mt-1 text-xs text-muted">
                Hết hạn: {new Date(preview.expiresAt).toLocaleString("vi-VN")}
              </p>
            </div>

            {requiresLogin ? (
              <Link
                className={`${actionStyles("primary")} w-full`}
                href={`/login?returnTo=${encodeURIComponent(`/invitations/${token}`)}`}
              >
                Đăng nhập để chấp nhận
              </Link>
            ) : (
              <Button className="w-full" onClick={() => void handleAccept()} loading={accepting}>
                {accepting ? "Đang xác nhận..." : "Chấp nhận lời mời"}
              </Button>
            )}
          </div>
        ) : null}
      </Card>
    </div>
  );
}
