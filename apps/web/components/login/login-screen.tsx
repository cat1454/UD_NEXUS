"use client";
// Màn hình SC-05 (T-040): đăng nhập Google OIDC (API-01, API-02) và chấp thuận dữ liệu cá nhân (API-03).
// Trạng thái phiên đọc từ API-04; mọi đường dẫn quay lại đã qua `safeReturnTo`.
import type { ConsentPurpose } from "@ud-nexus/core";
import { useCallback, useEffect, useRef, useState } from "react";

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
}

export function LoginScreen({ returnTo, errorCode }: LoginScreenProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Chặn gửi lặp ngay trong cùng một lượt sự kiện, trước khi React kịp vẽ lại nút đang bận.
  const isSendingRef = useRef(false);
  const [consentProblem, setConsentProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<Problem | null>(null);
  const loginError = describeLoginError(errorCode);

  useEffect(() => {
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
  }, [attempt]);

  // Đã đăng nhập đủ điều kiện: về trang trước đó (đường dẫn nội bộ, không phải /login).
  useEffect(() => {
    if (phase.kind === "signed-in") window.location.replace(returnTo);
  }, [phase.kind, returnTo]);

  // Quay lại bằng nút Back từ Google (bfcache) thì nút không được kẹt ở "Đang chuyển hướng".
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) setIsRedirecting(false);
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  const signIn = useCallback(() => {
    if (isRedirecting) return;
    setIsRedirecting(true);
    window.location.assign(googleStartUrl(returnTo));
  }, [isRedirecting, returnTo]);

  async function sendConsents(chosen: ReadonlySet<ConsentPurpose>) {
    if (phase.kind !== "consent" || isSendingRef.current) return;
    isSendingRef.current = true;
    setIsSubmitting(true);
    setConsentProblem(null);
    try {
      const response = await fetch(CONSENTS_API_PATH, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", [CSRF_HEADER]: phase.csrfToken },
        body: consentRequestBody(chosen),
      });
      const outcome = classifyConsentResponse(response.status, await readJson(response));
      if (outcome.kind === "granted") setPhase({ kind: "signed-in" });
      else if (outcome.kind === "suspended") setPhase({ kind: "suspended" });
      else if (outcome.kind === "session-expired") {
        setNotice(outcome.problem);
        setPhase({ kind: "guest" });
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

  function retrySession() {
    setPhase({ kind: "loading" });
    setAttempt((value) => value + 1);
  }

  const step = phase.kind === "consent" ? 2 : 1;
  const showSteps = phase.kind === "guest" || phase.kind === "consent";
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,44fr)_minmax(0,56fr)] lg:items-start">
      <div className="lg:col-start-2 lg:row-start-1">
        {showSteps && <LoginSteps current={step} />}
        {phase.kind === "loading" && <LoginLoadingCard />}
        {phase.kind === "guest" && (
          <SignInCard
            error={loginError}
            notice={notice}
            isRedirecting={isRedirecting}
            onSignIn={signIn}
          />
        )}
        {phase.kind === "consent" && (
          <ConsentCard
            isSubmitting={isSubmitting}
            problem={consentProblem}
            onSubmit={submitConsents}
          />
        )}
        {phase.kind === "suspended" && <SuspendedCard />}
        {phase.kind === "signed-in" && <SignedInCard returnTo={returnTo} />}
        {phase.kind === "failed" && (
          <SessionFailedCard problem={phase.problem} onRetry={retrySession} />
        )}
      </div>
      <LoginIntro className="lg:col-start-1 lg:row-start-1" />
    </div>
  );
}
