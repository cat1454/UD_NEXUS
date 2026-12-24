"use client";
// Màn hình SC-05 (T-040): đăng nhập Google OIDC (API-01, API-02) và chấp thuận dữ liệu cá nhân (API-03).
// Trạng thái phiên đọc từ API-04; mọi đường dẫn quay lại đã qua `safeReturnTo`.
import type { ConsentPurpose } from "@ud-nexus/core";
import { useEffect, useRef, useState } from "react";

import {
  ConsentCard,
  LoginLoadingCard,
  LoginSteps,
  SessionFailedCard,
  SignInCard,
  SignedInCard,
  SuspendedCard,
} from "./login-cards";
import { LoginIntro } from "./login-intro";
import {
  CONSENTS_API_PATH,
  CSRF_HEADER,
  NETWORK_PROBLEM,
  SESSION_API_PATH,
  classifyConsentResponse,
  classifySession,
  consentRequestBody,
  describeLoginError,
  googleStartUrl,
  loginAudienceOf,
  resolveClientPostLoginTarget,
  safeReturnTo,
  type LoginPhase,
  type Problem,
} from "./login-logic";

type Phase = LoginPhase | { readonly kind: "loading" };

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

interface LoginScreenProps {
  /** Đã qua `safeReturnTo` ở máy chủ; vẫn được kiểm lại khi dùng. */
  readonly returnTo: string;
  /** Giá trị `?error=` mà API-02 chuyển về. */
  readonly errorCode?: string;
  /** Máy chủ biết chắc trình duyệt chưa có phiên: hiện ngay thẻ đăng nhập, khỏi hỏi API-04 rồi nhận 401. */
  readonly startAsGuest?: boolean;
}

export function LoginScreen({ returnTo, errorCode, startAsGuest = false }: LoginScreenProps) {
  const safeTarget = safeReturnTo(returnTo);
  const audience = loginAudienceOf(safeTarget);
  const [phase, setPhase] = useState<Phase>({ kind: startAsGuest ? "guest" : "loading" });
  const [attempt, setAttempt] = useState(0);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Chặn gửi lặp ngay trong cùng một lượt sự kiện, trước khi React kịp vẽ lại nút đang bận.
  const isSendingRef = useRef(false);
  const [consentProblem, setConsentProblem] = useState<Problem | null>(null);
  const [canRefreshCsrf, setCanRefreshCsrf] = useState(false);
  const [isRefreshingCsrf, setIsRefreshingCsrf] = useState(false);
  const [notice, setNotice] = useState<Problem | null>(null);
  const loginError = describeLoginError(errorCode);

  // `attempt` tăng khi bấm Thử lại hoặc quay lại bằng nút Back: lúc đó phiên có thể đã đổi nên luôn hỏi lại.
  const skipSessionRead = startAsGuest && attempt === 0;
  useEffect(() => {
    if (skipSessionRead) return undefined;
    const controller = new AbortController();
    fetch(SESSION_API_PATH, {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => classifySession(response.status, await readJson(response)))
      .then(setPhase)
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setPhase({ kind: "failed", problem: NETWORK_PROBLEM });
      });
    return () => controller.abort();
  }, [attempt, skipSessionRead]);

  const redirectTarget = resolveClientPostLoginTarget(
    safeTarget,
    phase.kind === "signed-in" ? phase.systemRole : undefined,
  );

  // Đã đăng nhập đủ điều kiện: về trang đích (sinh viên mặc định /feed, giữ nguyên returnTo cụ thể).
  useEffect(() => {
    if (phase.kind === "signed-in") window.location.replace(redirectTarget);
  }, [phase.kind, redirectTarget]);

  // Quay lại bằng nút Back (bfcache): bỏ trạng thái chuyển hướng và đọc lại phiên tránh dữ liệu cũ.
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setIsRedirecting(false);
      setAttempt((value) => value + 1);
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  function signIn() {
    if (isRedirecting) return;
    setIsRedirecting(true);
    window.location.assign(googleStartUrl(safeTarget));
  }

  async function sendConsents(chosen: ReadonlySet<ConsentPurpose>) {
    if (phase.kind !== "consent" || isSendingRef.current) return;
    isSendingRef.current = true;
    setIsSubmitting(true);
    setConsentProblem(null);
    setCanRefreshCsrf(false);
    try {
      const response = await fetch(CONSENTS_API_PATH, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", [CSRF_HEADER]: phase.csrfToken },
        body: consentRequestBody(chosen),
      });
      const outcome = classifyConsentResponse(response.status, await readJson(response));
      if (outcome.kind === "granted")
        setPhase({
          kind: "signed-in",
          ...(phase.systemRole ? { systemRole: phase.systemRole } : {}),
        });
      else if (outcome.kind === "suspended") setPhase({ kind: "suspended" });
      else if (outcome.kind === "session-expired") {
        setNotice(outcome.problem);
        setPhase({ kind: "guest" });
      } else if (outcome.kind === "csrf-invalid") {
        setConsentProblem(outcome.problem);
        setCanRefreshCsrf(true);
      } else setConsentProblem(outcome.problem);
    } catch {
      setConsentProblem(NETWORK_PROBLEM);
    } finally {
      isSendingRef.current = false;
      setIsSubmitting(false);
    }
  }

  function submitConsents(chosen: ReadonlySet<ConsentPurpose>) {
    void sendConsents(chosen);
  }

  /** Làm mới mã CSRF qua API-04 mà không tháo `ConsentCard`, giữ nguyên các ô đã chọn. */
  async function refreshConsentSession() {
    if (isRefreshingCsrf) return;
    setIsRefreshingCsrf(true);
    try {
      const response = await fetch(SESSION_API_PATH, {
        credentials: "same-origin",
        cache: "no-store",
      });
      const next = classifySession(response.status, await readJson(response));
      setPhase(next);
      if (next.kind === "consent") {
        setConsentProblem(null);
        setCanRefreshCsrf(false);
      }
    } catch {
      setConsentProblem(NETWORK_PROBLEM);
    } finally {
      setIsRefreshingCsrf(false);
    }
  }

  function retrySession() {
    setPhase({ kind: "loading" });
    setAttempt((value) => value + 1);
  }

  // Dòng các bước hiện ngay từ lúc đang tải (chưa đánh dấu bước nào) để thẻ đăng nhập không bị
  // đẩy xuống khi phiên trả về.
  const step = phase.kind === "consent" ? 2 : phase.kind === "loading" ? 0 : 1;
  const showSteps = phase.kind === "loading" || phase.kind === "guest" || phase.kind === "consent";
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,44fr)_minmax(0,56fr)] lg:items-start">
      <div className="lg:col-start-2 lg:row-start-1">
        {showSteps && <LoginSteps current={step} audience={audience} />}
        {phase.kind === "loading" && <LoginLoadingCard />}
        {phase.kind === "guest" && (
          <SignInCard
            audience={audience}
            error={loginError}
            notice={notice}
            isRedirecting={isRedirecting}
            onSignIn={signIn}
          />
        )}
        {phase.kind === "consent" && (
          <ConsentCard
            audience={audience}
            isSubmitting={isSubmitting}
            problem={consentProblem}
            onSubmit={submitConsents}
            onRetry={canRefreshCsrf ? () => void refreshConsentSession() : undefined}
            isRetrying={isRefreshingCsrf}
          />
        )}
        {phase.kind === "suspended" && <SuspendedCard />}
        {phase.kind === "signed-in" && <SignedInCard returnTo={redirectTarget} />}
        {phase.kind === "failed" && (
          <SessionFailedCard problem={phase.problem} onRetry={retrySession} />
        )}
      </div>
      <LoginIntro audience={audience} className="lg:col-start-1 lg:row-start-1" />
    </div>
  );
}
