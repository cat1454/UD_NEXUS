"use client";
// Yêu cầu dữ liệu gần nhất của một loại (API-13, API-14, API-153); tự hỏi lại khi còn đang xử lý.
import { useCallback, useEffect, useState } from "react";

import { requestPortalJson, type ApiProblem } from "@/lib/portal/api-client";

import { isOpenRequest, type DataRequest } from "./privacy-model";

const API_PATH = "/api/v1/me/data-requests";
const POLL_MS = 5_000;
const UNAUTHENTICATED = 401;

export type DataRequestKind = "EXPORT" | "DELETE";

type LoadResult =
  | { readonly ok: true; readonly request: DataRequest | null }
  | { readonly ok: false; readonly status: number; readonly problem: ApiProblem };

async function loadLatest(kind: DataRequestKind): Promise<LoadResult> {
  const list = await requestPortalJson<{ data: readonly { requestId: string }[] }>(
    `${API_PATH}?kind=${kind}&page=1&size=1`,
  );
  if (!list.ok) return list;
  const latest = list.data.data[0];
  if (latest === undefined) return { ok: true, request: null };
  const detail = await requestPortalJson<DataRequest>(`${API_PATH}/${latest.requestId}`);
  return detail.ok ? { ok: true, request: detail.data } : detail;
}

export function useDataRequest(kind: DataRequestKind) {
  const [request, setRequest] = useState<DataRequest | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadProblem, setLoadProblem] = useState<ApiProblem | null>(null);
  const [isSignedOut, setIsSignedOut] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const isOpen = isOpenRequest(request);

  useEffect(() => {
    let isCurrent = true;
    void loadLatest(kind).then((result) => {
      if (!isCurrent) return;
      if (result.ok) {
        setRequest(result.request);
        setIsLoaded(true);
        setLoadProblem(null);
      } else if (result.status === UNAUTHENTICATED) {
        setIsSignedOut(true);
      } else {
        setLoadProblem(result.problem);
      }
    });
    return () => {
      isCurrent = false;
    };
  }, [kind, attempt]);

  useEffect(() => {
    if (!isOpen || isSignedOut) return undefined;
    const timer = setInterval(() => setAttempt((value) => value + 1), POLL_MS);
    return () => clearInterval(timer);
  }, [isOpen, isSignedOut]);

  /** Trả lỗi để nơi gọi hiển thị, hoặc `null` khi đã nhận yêu cầu. */
  const submit = useCallback(
    async (confirmText?: string): Promise<ApiProblem | null> => {
      const result = await requestPortalJson<{ requestId: string; requestedAt: string }>(API_PATH, {
        method: "POST",
        body: { kind, ...(confirmText === undefined ? {} : { confirmText }) },
      });
      if (!result.ok) return result.problem;
      setRequest({
        requestId: result.data.requestId,
        status: "PENDING",
        createdAt: result.data.requestedAt,
        processedAt: null,
        exportExpiresAt: null,
        downloadUrl: null,
        rejectReason: null,
      });
      setIsLoaded(true);
      setLoadProblem(null);
      return null;
    },
    [kind],
  );

  return {
    request,
    isOpen,
    isLoaded,
    // Hỏi lại lỗi giữa chừng thì giữ trạng thái cũ, lượt sau tự thử tiếp.
    loadProblem: isLoaded ? null : loadProblem,
    isSignedOut,
    submit,
    retry: () => setAttempt((value) => value + 1),
  };
}
