"use client";
// Trang Lời mời của tôi (/invitations, SC-41): người đã có tài khoản nhận lời mời ngay trong ứng dụng,
// không cần tìm liên kết trong thư (API-204).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button, EmptyState, ErrorAlert, Icon } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";
import type { ReceivedInvitation } from "@/lib/invitations/received";
import { acceptReceivedInvitation, isClientApiError } from "@/lib/judging/api-client";
import {
  describeInvitationKind,
  describeJudgingMutationError,
  postAcceptDestination,
} from "@/lib/judging/view-models";

import {
  describeExpiry,
  invitationBadgeLabel,
  invitationNextStepSentence,
} from "./invitation-display";

const CARD = "flex flex-col gap-4 rounded-md border bg-surface p-5 shadow-sm";
const ACTION = "w-full sm:w-auto sm:self-start";

type ItemState =
  | { readonly status: "idle" | "accepting" | "accepted" }
  | {
      readonly status: "failed";
      readonly title: string;
      readonly message: string;
      readonly hint: string;
      readonly correlationId: string | null;
    };

export function ReceivedInvitationsView({
  invitations,
  nowMs,
}: {
  readonly invitations: readonly ReceivedInvitation[];
  readonly nowMs: number;
}) {
  // Giữ danh sách lúc mở trang, để lời mời vừa nhận còn hiện bước tiếp theo sau khi refresh quyền.
  const [items] = useState(invitations);
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-text">Lời mời của tôi</h1>
        <p className="text-muted">
          Lời mời làm giám khảo, cố vấn hoặc vào Ban tổ chức, gửi tới email tài khoản của bạn.
        </p>
      </header>
      {items.length === 0 ? (
        <EmptyState
          headingLevel={2}
          title="Bạn không có lời mời nào đang chờ"
          description="Lời mời đã nhận, đã thu hồi hoặc quá hạn không còn hiện ở đây."
        />
      ) : (
        <ul className="flex flex-col gap-4">
          {items.map((invitation) => (
            <li key={invitation.id}>
              <InvitationItem invitation={invitation} nowMs={nowMs} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function InvitationItem({
  invitation,
  nowMs,
}: {
  readonly invitation: ReceivedInvitation;
  readonly nowMs: number;
}) {
  const router = useRouter();
  const [state, setState] = useState<ItemState>({ status: "idle" });
  const { id, kind, targetName } = invitation;
  const expiry = describeExpiry(invitation.expiresAt, nowMs);

  async function handleAccept() {
    setState({ status: "accepting" });
    try {
      await acceptReceivedInvitation(id);
      setState({ status: "accepted" });
      // Khung trang đọc lại quyền để hiện không gian làm việc mới.
      router.refresh();
    } catch (error: unknown) {
      setState(
        isClientApiError(error)
          ? {
              status: "failed",
              ...describeJudgingMutationError(error, "accept"),
              correlationId: error.correlationId,
            }
          : {
              status: "failed",
              title: "Chưa chấp nhận được lời mời",
              message: "Không thể kết nối tới máy chủ.",
              hint: "Kiểm tra kết nối mạng rồi thử lại.",
              correlationId: null,
            },
      );
    }
  }

  if (state.status === "accepted") {
    const nextStep = postAcceptDestination(kind);
    return (
      <article role="status" className={cx(CARD, "border-success")}>
        <h2 className="flex items-start gap-2 text-lg font-semibold break-words text-text">
          <Icon name="check" className="mt-1 shrink-0 text-success" />
          Đã nhận lời mời: {targetName}
        </h2>
        <p className="text-text">{nextStep.note}</p>
        <Link href={{ pathname: nextStep.href }} className={cx(actionStyles("cta"), ACTION)}>
          {nextStep.label}
        </Link>
      </article>
    );
  }

  return (
    <article className={cx(CARD, "border-border")}>
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium text-muted">{invitationBadgeLabel(kind)}</p>
        <h2 className="text-lg font-semibold break-words text-text">{targetName}</h2>
        <p className="text-sm text-muted">{describeInvitationKind(kind).roleSummary}</p>
      </div>
      <p className="text-text">{invitationNextStepSentence(kind)}</p>
      <p className="flex flex-wrap items-center gap-x-2 text-sm text-text tabular-nums">
        <span>Hiệu lực đến {expiry.label}</span>
        {expiry.timeLeft !== null && (
          <span className={expiry.tone === "warning" ? "font-medium text-warning" : "text-muted"}>
            {expiry.timeLeft}
          </span>
        )}
      </p>
      {state.status === "failed" && (
        <ErrorAlert
          title={state.title}
          message={state.message}
          hint={state.hint}
          correlationId={state.correlationId}
        />
      )}
      <Button
        variant="cta"
        className={ACTION}
        loading={state.status === "accepting"}
        aria-label={`Chấp nhận ${invitationBadgeLabel(kind).toLocaleLowerCase("vi-VN")}: ${targetName}`}
        onClick={() => void handleAccept()}
      >
        {state.status === "accepting" ? "Đang chấp nhận…" : "Chấp nhận lời mời"}
      </Button>
    </article>
  );
}
