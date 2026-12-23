"use client";
// Các hộp thoại thao tác nghiệp vụ SC-28: thu hồi/rút giám khảo (API-168),
// thay giám khảo quá hạn (API-99) và mở khóa bảng điểm (API-100).
import { useId, useRef, useState } from "react";

import { ConfirmDialog, ErrorAlert, Icon } from "@/components/ui";
import {
  isClientApiError,
  replaceJudgeAssignment,
  revokeJudgeInvitation,
  unlockJudgeScore,
  type CompetitionJudgeItem,
  type RoundJudgeAssignmentRow,
} from "@/lib/judging/api-client";
import {
  MAX_ASSIGNMENT_REASON_LENGTH,
  MAX_REVOKE_REASON_LENGTH,
  describeJudgingMutationError,
  formatJudgingDateTime,
  getAcceptedJudges,
  getShortId,
} from "@/lib/judging/view-models";

interface DialogMutationError {
  readonly title: string;
  readonly message: string;
  readonly hint: string;
  readonly correlationId: string | null;
}

export function ReasonTextarea({
  label,
  hint,
  value,
  maxLength,
  disabled,
  error,
  onChange,
}: {
  readonly label: string;
  readonly hint: string;
  readonly value: string;
  readonly maxLength: number;
  readonly disabled: boolean;
  readonly error: string | null;
  readonly onChange: (value: string) => void;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const counterId = `${id}-counter`;
  const describedBy = [hintId, error !== null && errorId, counterId].filter(Boolean).join(" ");

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium text-text">
        {label}
        <span aria-hidden="true" className="text-danger">
          {" *"}
        </span>
      </label>
      <p id={hintId} className="text-sm text-muted">
        {hint}
      </p>
      <textarea
        id={id}
        rows={3}
        required
        maxLength={maxLength}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error !== null || undefined}
        aria-describedby={describedBy}
        className="min-h-24 w-full rounded-md border border-border-control bg-surface p-3 text-base text-text focus:border-primary disabled:cursor-not-allowed disabled:bg-surface-sunken aria-[invalid=true]:border-2 aria-[invalid=true]:border-danger"
      />
      <div className="flex items-start justify-between gap-2 text-sm">
        {error !== null ? (
          <p id={errorId} aria-live="polite" className="flex items-start gap-1 text-danger">
            <Icon name="alert" className="mt-0.5" />
            <span>{error}</span>
          </p>
        ) : (
          <span />
        )}
        <p id={counterId} className="shrink-0 text-muted tabular-nums">
          {value.length}/{maxLength} ký tự
        </p>
      </div>
    </div>
  );
}

export interface RevokeJudgeDialogProps {
  readonly competitionId: string;
  readonly judge: CompetitionJudgeItem | null;
  readonly onClose: () => void;
  readonly onSuccess: (message: string) => void;
}

export function RevokeJudgeDialog({
  competitionId,
  judge,
  onClose,
  onSuccess,
}: RevokeJudgeDialogProps) {
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<DialogMutationError | null>(null);
  const inFlightRef = useRef(false);

  const isAccepted = judge?.invitationStatus === "ACCEPTED";
  const displayName = judge?.name ?? (judge ? `Lời mời #${getShortId(judge.invitationId)}` : "");

  function resetAndClose() {
    setReason("");
    setReasonError(null);
    setApiError(null);
    onClose();
  }

  async function handleConfirm() {
    if (!judge || inFlightRef.current || loading) return;
    const trimmed = reason.trim();
    if (trimmed.length === 0) {
      setReasonError("Bắt buộc nhập lý do trước khi thực hiện.");
      return;
    }
    setReasonError(null);
    setApiError(null);
    inFlightRef.current = true;
    setLoading(true);
    try {
      await revokeJudgeInvitation(competitionId, judge.invitationId, trimmed);
      setReason("");
      onSuccess(
        isAccepted
          ? `Đã rút giám khảo ${displayName} khỏi Hội đồng chấm. Lịch sử phân công và bảng điểm đã khóa vẫn được giữ nguyên.`
          : `Đã thu hồi lời mời #${getShortId(judge.invitationId)}.`,
      );
      onClose();
    } catch (error: unknown) {
      if (isClientApiError(error)) {
        const mapped = describeJudgingMutationError(error, "revoke");
        setApiError({ ...mapped, correlationId: error.correlationId });
      } else {
        setApiError({
          title: "Chưa thu hồi được lời mời",
          message: "Không thể kết nối tới máy chủ.",
          hint: "Kiểm tra kết nối mạng rồi thử lại.",
          correlationId: null,
        });
      }
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }

  return (
    <ConfirmDialog
      open={judge !== null}
      onClose={resetAndClose}
      onConfirm={() => void handleConfirm()}
      title={isAccepted ? "Rút giám khảo khỏi hội đồng" : "Thu hồi lời mời giám khảo"}
      description={
        isAccepted
          ? `Bạn sắp rút ${displayName} khỏi Hội đồng chấm. Các bảng điểm đã khóa và lịch sử phân công cũ vẫn được giữ nguyên. Nếu giám khảo còn bài đang chấm chưa khóa, hãy thay thế trước.`
          : `Đường dẫn của ${displayName} sẽ mất hiệu lực ngay sau khi thu hồi và không thể dùng để tham gia hội đồng.`
      }
      confirmLabel={isAccepted ? "Rút giám khảo khỏi hội đồng" : "Thu hồi lời mời"}
      irreversible
      confirmVariant="danger"
      loading={loading}
    >
      <ReasonTextarea
        label="Lý do thực hiện"
        hint="Không nhập thông tin cá nhân nhạy cảm (số điện thoại, email cá nhân…) vào lý do lưu vết."
        value={reason}
        maxLength={MAX_REVOKE_REASON_LENGTH}
        disabled={loading}
        error={reasonError}
        onChange={(next) => {
          setReason(next);
          if (reasonError !== null) setReasonError(null);
          if (apiError !== null) setApiError(null);
        }}
      />
      {apiError !== null && (
        <ErrorAlert
          title={apiError.title}
          message={apiError.message}
          hint={apiError.hint}
          correlationId={apiError.correlationId}
        />
      )}
    </ConfirmDialog>
  );
}

export interface ReplaceJudgeDialogProps {
  readonly assignment: RoundJudgeAssignmentRow | null;
  readonly judges: readonly CompetitionJudgeItem[];
  readonly activeJudgeIdsOnSubmission: ReadonlySet<string>;
  readonly onClose: () => void;
  readonly onSuccess: (message: string) => void;
}

export function ReplaceJudgeDialog({
  assignment,
  judges,
  activeJudgeIdsOnSubmission,
  onClose,
  onSuccess,
}: ReplaceJudgeDialogProps) {
  const selectId = useId();
  const selectHintId = useId();
  const selectErrorId = useId();
  const [newJudgeId, setNewJudgeId] = useState("");
  const [reason, setReason] = useState("");
  const [judgeError, setJudgeError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<DialogMutationError | null>(null);
  const inFlightRef = useRef(false);

  const candidates = assignment
    ? getAcceptedJudges(judges).filter(
        (judge) =>
          judge.judgeId !== assignment.judgeId && !activeJudgeIdsOnSubmission.has(judge.judgeId),
      )
    : [];

  function resetAndClose() {
    setNewJudgeId("");
    setReason("");
    setJudgeError(null);
    setReasonError(null);
    setApiError(null);
    onClose();
  }

  async function handleConfirm() {
    if (!assignment || inFlightRef.current || loading) return;
    let hasError = false;
    if (newJudgeId === "") {
      setJudgeError("Chọn một giám khảo thay thế.");
      hasError = true;
    } else {
      setJudgeError(null);
    }
    const trimmed = reason.trim();
    if (trimmed.length === 0) {
      setReasonError("Bắt buộc nhập lý do thay thế giám khảo.");
      hasError = true;
    } else {
      setReasonError(null);
    }
    if (hasError) return;

    setApiError(null);
    inFlightRef.current = true;
    setLoading(true);
    try {
      await replaceJudgeAssignment(assignment.assignmentId, { newJudgeId, reason: trimmed });
      setNewJudgeId("");
      setReason("");
      onSuccess(
        `Đã thay thế giám khảo ${assignment.judgeName} cho đội ${assignment.teamName}. Lịch sử phân công cũ vẫn được lưu lại.`,
      );
      onClose();
    } catch (error: unknown) {
      if (isClientApiError(error)) {
        const mapped = describeJudgingMutationError(error, "replace");
        setApiError({ ...mapped, correlationId: error.correlationId });
      } else {
        setApiError({
          title: "Chưa thay thế được giám khảo",
          message: "Không thể kết nối tới máy chủ.",
          hint: "Kiểm tra kết nối mạng rồi thử lại.",
          correlationId: null,
        });
      }
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }

  return (
    <ConfirmDialog
      open={assignment !== null}
      onClose={resetAndClose}
      onConfirm={() => void handleConfirm()}
      title="Thay thế giám khảo quá hạn"
      description={
        assignment
          ? `Đội ${assignment.teamName} — phân công hiện tại của ${assignment.judgeName} (hạn ${formatJudgingDateTime(assignment.dueAt)}). Máy chủ sẽ kiểm tra lại hạn chấm, xung đột lợi ích và điều kiện hợp lệ khi xác nhận.`
          : ""
      }
      confirmLabel="Xác nhận thay giám khảo"
      confirmVariant="primary"
      loading={loading}
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={selectId} className="font-medium text-text">
          Giám khảo thay thế
          <span aria-hidden="true" className="text-danger">
            {" *"}
          </span>
        </label>
        <p id={selectHintId} className="text-sm text-muted">
          Chỉ liệt kê giám khảo đã chấp nhận lời mời và chưa phụ trách bài này.
        </p>
        <select
          id={selectId}
          required
          value={newJudgeId}
          disabled={loading || candidates.length === 0}
          onChange={(event) => {
            setNewJudgeId(event.target.value);
            if (judgeError !== null) setJudgeError(null);
            if (apiError !== null) setApiError(null);
          }}
          aria-invalid={judgeError !== null || undefined}
          aria-describedby={judgeError !== null ? `${selectHintId} ${selectErrorId}` : selectHintId}
          className="min-h-touch w-full rounded-md border border-border-control bg-surface px-3 text-base text-text focus:border-primary disabled:cursor-not-allowed disabled:bg-surface-sunken aria-[invalid=true]:border-2 aria-[invalid=true]:border-danger"
        >
          <option value="">
            {candidates.length === 0
              ? "Không có giám khảo thay thế khả dụng"
              : "Chọn giám khảo thay thế…"}
          </option>
          {candidates.map((judge) => {
            const warningTag = !judge.coiDeclared
              ? " (chưa khai báo xung đột)"
              : judge.conflictFaculties.length > 0 || judge.conflictTeamIds.length > 0
                ? " (có lưu ý xung đột)"
                : "";
            return (
              <option key={judge.judgeId} value={judge.judgeId ?? ""}>
                {judge.name ?? `Lời mời ${getShortId(judge.invitationId)}`}
                {warningTag}
              </option>
            );
          })}
        </select>
        {judgeError !== null && (
          <p
            id={selectErrorId}
            aria-live="polite"
            className="flex items-start gap-1 text-sm text-danger"
          >
            <Icon name="alert" className="mt-0.5" />
            <span>{judgeError}</span>
          </p>
        )}
      </div>

      <ReasonTextarea
        label="Lý do thay thế"
        hint="Ghi rõ nguyên nhân chuyển giao để lưu nhật ký kiểm toán."
        value={reason}
        maxLength={MAX_ASSIGNMENT_REASON_LENGTH}
        disabled={loading}
        error={reasonError}
        onChange={(next) => {
          setReason(next);
          if (reasonError !== null) setReasonError(null);
          if (apiError !== null) setApiError(null);
        }}
      />

      {apiError !== null && (
        <ErrorAlert
          title={apiError.title}
          message={apiError.message}
          hint={apiError.hint}
          correlationId={apiError.correlationId}
        />
      )}
    </ConfirmDialog>
  );
}

export interface UnlockScoreDialogProps {
  readonly assignment: RoundJudgeAssignmentRow | null;
  readonly onClose: () => void;
  readonly onSuccess: (message: string) => void;
}

export function UnlockScoreDialog({ assignment, onClose, onSuccess }: UnlockScoreDialogProps) {
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<DialogMutationError | null>(null);
  const inFlightRef = useRef(false);

  function resetAndClose() {
    setReason("");
    setReasonError(null);
    setApiError(null);
    onClose();
  }

  async function handleConfirm() {
    if (!assignment || !assignment.scoreId || inFlightRef.current || loading) return;
    const trimmed = reason.trim();
    if (trimmed.length === 0) {
      setReasonError("Bắt buộc nhập lý do mở khóa bảng điểm.");
      return;
    }
    setReasonError(null);
    setApiError(null);
    inFlightRef.current = true;
    setLoading(true);
    try {
      await unlockJudgeScore(assignment.scoreId, trimmed);
      setReason("");
      onSuccess(
        `Đã mở khóa bảng điểm của ${assignment.judgeName} cho đội ${assignment.teamName}. Điểm số và nhận xét hiện có được giữ nguyên để giám khảo cập nhật.`,
      );
      onClose();
    } catch (error: unknown) {
      if (isClientApiError(error)) {
        const mapped = describeJudgingMutationError(error, "unlock");
        setApiError({ ...mapped, correlationId: error.correlationId });
      } else {
        setApiError({
          title: "Chưa mở khóa được bảng điểm",
          message: "Không thể kết nối tới máy chủ.",
          hint: "Kiểm tra kết nối mạng rồi thử lại.",
          correlationId: null,
        });
      }
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }

  return (
    <ConfirmDialog
      open={assignment !== null}
      onClose={resetAndClose}
      onConfirm={() => void handleConfirm()}
      title="Mở khóa bảng điểm"
      description={
        assignment
          ? `Bạn sắp mở khóa bảng điểm của ${assignment.judgeName} cho đội ${assignment.teamName}. Điểm số và nhận xét đã lưu không bị xóa; giám khảo sẽ nhận thông báo để tiếp tục chỉnh sửa và khóa lại.`
          : ""
      }
      confirmLabel="Mở khóa bảng điểm"
      irreversible
      confirmVariant="primary"
      loading={loading}
    >
      <ReasonTextarea
        label="Lý do mở khóa"
        hint="Bắt buộc theo quy định minh bạch điểm số; nội dung này được ghi vào nhật ký kiểm toán."
        value={reason}
        maxLength={MAX_ASSIGNMENT_REASON_LENGTH}
        disabled={loading}
        error={reasonError}
        onChange={(next) => {
          setReason(next);
          if (reasonError !== null) setReasonError(null);
          if (apiError !== null) setApiError(null);
        }}
      />
      {apiError !== null && (
        <ErrorAlert
          title={apiError.title}
          message={apiError.message}
          hint={apiError.hint}
          correlationId={apiError.correlationId}
        />
      )}
    </ConfirmDialog>
  );
}
