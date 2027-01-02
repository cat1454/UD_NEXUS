// Hộp thông báo lỗi đăng ký Phiên ghép đội kèm nút đồng ý lưu lịch sử thảo luận và nút thử lại.
import { Button, ErrorAlert } from "@/components/ui";
import {
  CHAT_HISTORY_CONSENT_LABEL,
  isChatHistoryConsentError,
} from "@/lib/portal/chat-history-consent";

export interface RegistrationErrorDetail {
  readonly code?: string;
  readonly message: string;
  readonly hint: string;
}

export function RegistrationErrorAlert({
  errorDetail,
  consentBusy,
  onAcceptConsent,
  onRetry,
}: {
  readonly errorDetail: RegistrationErrorDetail;
  readonly consentBusy: boolean;
  readonly onAcceptConsent: () => void;
  readonly onRetry: () => void;
}) {
  return (
    <ErrorAlert
      message={errorDetail.message}
      hint={errorDetail.hint}
      action={
        isChatHistoryConsentError(errorDetail.code) ? (
          <Button variant="primary" size="sm" loading={consentBusy} onClick={onAcceptConsent}>
            {CHAT_HISTORY_CONSENT_LABEL}
          </Button>
        ) : undefined
      }
      onRetry={onRetry}
    />
  );
}
