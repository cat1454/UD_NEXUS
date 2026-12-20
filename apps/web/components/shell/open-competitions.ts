import { useEffect, useState } from "react";

import {
  buildCompetitionsApiUrl,
  DEFAULT_PORTAL_FILTERS,
  type CompetitionCardItem,
} from "@/components/competitions/portal-model";

export type OpenCompetitions =
  | { readonly kind: "error" }
  | {
      readonly kind: "ready";
      readonly items: readonly CompetitionCardItem[];
      readonly serverTime: string;
    };

const LIMIT = 10;
const pageUrl = (page: number) =>
  buildCompetitionsApiUrl({
    ...DEFAULT_PORTAL_FILTERS,
    status: "PUBLISHED",
    sort: "registrationDeadline,asc;title,asc",
    page,
    size: LIMIT,
  });

/** Giữ cuộc thi còn hạn đăng ký theo giờ máy chủ, theo thứ tự API trả (hạn gần nhất trước). */
export function pickOpenCompetitions(body: unknown, nowMs: number): CompetitionCardItem[] {
  const data = typeof body === "object" && body !== null && "data" in body ? body.data : undefined;
  return (Array.isArray(data) ? (data as CompetitionCardItem[]) : []).filter(
    (item) => Date.parse(item.registrationDeadline) > nowMs,
  );
}

// API-16 phân trang trước khi lọc hạn. Trang đầu có thể chỉ gồm cuộc thi hết hạn.
export async function loadOpenCompetitions(signal?: AbortSignal): Promise<OpenCompetitions> {
  const items: CompetitionCardItem[] = [];
  try {
    for (let page = 1; ; page++) {
      const response = await fetch(pageUrl(page), {
        headers: { Accept: "application/json" },
        signal,
      });
      if (!response.ok) return { kind: "error" };
      const body: unknown = await response.json();
      if (!body || typeof body !== "object" || !("data" in body) || !Array.isArray(body.data)) {
        return { kind: "error" };
      }
      const header = Date.parse(response.headers.get("date") ?? "");
      const now = Number.isFinite(header) ? header : Date.now();
      items.push(...pickOpenCompetitions(body, now));
      const meta = "meta" in body ? body.meta : null;
      const pages = meta && typeof meta === "object" && "totalPages" in meta ? meta.totalPages : 1;
      if (
        items.length >= LIMIT ||
        !body.data.length ||
        typeof pages !== "number" ||
        !Number.isSafeInteger(pages) ||
        page >= pages
      ) {
        return {
          kind: "ready",
          items: items.slice(0, LIMIT),
          serverTime: new Date(now).toISOString(),
        };
      }
    }
  } catch {
    return { kind: "error" };
  }
}

export function useOpenCompetitions(): OpenCompetitions | null {
  const [state, setState] = useState<OpenCompetitions | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let current: AbortController | undefined;
    const refresh = async () => {
      clearTimeout(timer);
      current?.abort();
      if (document.hidden) return;
      const request = new AbortController();
      current = request;
      const result = await loadOpenCompetitions(request.signal);
      if (request.signal.aborted) return;
      setState(result);
      if (result.kind !== "ready" || !result.items.length) return;
      const start = Date.now();
      const server = Date.parse(result.serverTime);
      const next = Math.min(
        ...result.items
          .flatMap((item) => [
            Date.parse(item.registrationDeadline),
            Date.parse(item.nextDropSessionAt ?? ""),
          ])
          .filter((t) => t > server),
      );
      const tick = () => {
        const now = server + (Date.now() - start);
        if (now >= next) {
          void refresh();
          return;
        }
        setState({ ...result, serverTime: new Date(now).toISOString() });
        timer = setTimeout(tick, Math.min(60000, next - now));
      };
      timer = setTimeout(tick, Math.min(60000, next - server));
    };
    const sync = () => void refresh();
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearTimeout(timer);
      current?.abort();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  return state;
}
