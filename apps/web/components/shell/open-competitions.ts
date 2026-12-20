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

// Lấy dư một ít vì cuộc thi đã công bố có thể đã qua hạn đăng ký.
export const OPEN_COMPETITIONS_API_URL = buildCompetitionsApiUrl({
  ...DEFAULT_PORTAL_FILTERS,
  status: "PUBLISHED",
  sort: "registrationDeadline,asc;title,asc",
  size: 10,
});

/** Giữ cuộc thi còn hạn đăng ký theo giờ máy chủ, theo thứ tự API trả (hạn gần nhất trước). */
export function pickOpenCompetitions(body: unknown, nowMs: number): CompetitionCardItem[] {
  const data = typeof body === "object" && body !== null && "data" in body ? body.data : undefined;
  return (Array.isArray(data) ? (data as CompetitionCardItem[]) : []).filter(
    (item) => Date.parse(item.registrationDeadline) > nowMs,
  );
}

// Trang chủ có hai chỗ cần danh sách này (dòng nhắc ở hero và mục cuộc thi): dùng chung một lần gọi API-16.
let pending: Promise<OpenCompetitions> | null = null;

async function fetchOpenCompetitions(): Promise<OpenCompetitions> {
  try {
    const response = await fetch(OPEN_COMPETITIONS_API_URL, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return { kind: "error" };
    const body: unknown = await response.json().catch(() => null);
    const header = Date.parse(response.headers.get("date") ?? "");
    const now = Number.isFinite(header) ? header : Date.now();
    return {
      kind: "ready",
      items: pickOpenCompetitions(body, now),
      serverTime: new Date(now).toISOString(),
    };
  } catch {
    return { kind: "error" };
  }
}

/** Mỗi lần trang chủ được dựng chỉ gọi API một lần; lần dựng sau (quay lại trang) tải mới. */
export function loadOpenCompetitions(): Promise<OpenCompetitions> {
  pending ??= fetchOpenCompetitions();
  return pending;
}

export function resetOpenCompetitions(): void {
  pending = null;
}

/** `null` khi đang tải. `owner` là chỗ giữ vòng đời: khi nó rời trang, lần sau tải lại. */
export function useOpenCompetitions({ owner = false } = {}): OpenCompetitions | null {
  const [state, setState] = useState<OpenCompetitions | null>(null);
  useEffect(() => {
    let active = true;
    void loadOpenCompetitions().then((result) => {
      if (active) setState(result);
    });
    return () => {
      active = false;
      if (owner) resetOpenCompetitions();
    };
  }, [owner]);
  return state;
}
