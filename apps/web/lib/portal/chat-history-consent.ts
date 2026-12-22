import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";

import { requestPortalJson, type ApiCallResult } from "./api-client";

export const CHAT_HISTORY_CONSENT_LABEL = "Đồng ý lưu lịch sử thảo luận";
export const CHAT_HISTORY_CONSENT_CODE = "CONSENT_REQUIRED";
export const CONSENTS_API_PATH = "/api/v1/auth/consents";

export function isChatHistoryConsentError(code?: string | null): boolean {
  return code === CHAT_HISTORY_CONSENT_CODE;
}

export interface GrantConsentResponse {
  readonly consents: ReadonlyArray<{
    readonly purpose: string;
    readonly termsVersion: string;
    readonly grantedAt: string;
  }>;
}

/** Ghi nhận chấp thuận CHAT_HISTORY ở phiên bản điều khoản hiện hành (tự kèm x-csrf-token). */
export function grantChatHistoryConsent(): Promise<ApiCallResult<GrantConsentResponse>> {
  return requestPortalJson<GrantConsentResponse>(CONSENTS_API_PATH, {
    method: "POST",
    body: {
      purposes: ["CHAT_HISTORY"],
      termsVersion: CONSENT_POLICY_VERSION,
    },
  });
}
