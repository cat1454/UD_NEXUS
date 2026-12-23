"use client";

import { useEffect, useState } from "react";

import { requestPortalJson, type ApiProblem } from "@/lib/portal/api-client";

export type StatisticsState<T> =
  | { readonly kind: "loading"; readonly previous?: T }
  | { readonly kind: "ready"; readonly data: T }
  | { readonly kind: "error"; readonly problem: ApiProblem };

/** Tải số liệu theo URL; giữ số liệu cũ trong lúc tải để bảng không nhấp nháy khi đổi bộ lọc. */
export function useStatistics<T>(url: string) {
  const [retryToken, setRetryToken] = useState(0);
  const key = `${url}#${retryToken}`;
  const [result, setResult] = useState<{ key: string; data?: T; problem?: ApiProblem }>({
    key: "",
  });

  useEffect(() => {
    let isCurrent = true;
    void requestPortalJson<T>(url).then((response) => {
      if (!isCurrent) return;
      setResult(response.ok ? { key, data: response.data } : { key, problem: response.problem });
    });
    return () => {
      isCurrent = false;
    };
  }, [key, url]);

  let state: StatisticsState<T>;
  if (result.key !== key) state = { kind: "loading", previous: result.data };
  else if (result.data !== undefined) state = { kind: "ready", data: result.data };
  else state = { kind: "error", problem: result.problem! };
  return { state, retry: () => setRetryToken((token) => token + 1) };
}
