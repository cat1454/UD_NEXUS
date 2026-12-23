"use client";

import type { PageMeta } from "@ud-nexus/core";
import { useEffect, useState } from "react";

import { computeServerOffsetMs } from "@/components/ui/countdown";

import {
  parseApiErrorResponse,
  type CompetitionCardItem,
  type CompetitionGroup,
  type CompetitionListResponse,
  type CompetitionOrganizerUnit,
  type PortalErrorInfo,
} from "./portal-model";

export type CompetitionListState =
  | { readonly kind: "loading"; readonly requestKey: string }
  | {
      readonly kind: "ready";
      readonly requestKey: string;
      readonly items: readonly CompetitionCardItem[];
      readonly meta: PageMeta;
      readonly groups: readonly CompetitionGroup[] | null;
      readonly serverTime: string;
      readonly serverOffsetMs: number;
    }
  | { readonly kind: "error"; readonly requestKey: string; readonly error: PortalErrorInfo };

/** Tải một trang API-16; mỗi `apiUrl` là một lượt tải, phản hồi cũ bị bỏ qua. */
export function useCompetitionList(
  apiUrl: string,
  { page, size, initialServerTime }: { page: number; size: number; initialServerTime: string },
) {
  const [retryToken, setRetryToken] = useState(0);
  const [fallbackServerTime] = useState(initialServerTime);
  const [fallbackServerOffsetMs] = useState(() =>
    computeServerOffsetMs(initialServerTime, Date.now()),
  );
  const requestKey = `${apiUrl}#${retryToken}`;
  const [fetchState, setFetchState] = useState<CompetitionListState>({
    kind: "loading",
    requestKey: "",
  });
  const state: CompetitionListState =
    fetchState.requestKey === requestKey ? fetchState : { kind: "loading", requestKey };

  // Lưu danh sách đơn vị & lĩnh vực đã gặp để bộ lọc không bị trống khi kết quả lọc bằng 0.
  const [knownUnits, setKnownUnits] = useState<ReadonlyMap<string, CompetitionOrganizerUnit>>(
    () => new Map(),
  );
  const [knownFields, setKnownFields] = useState<readonly string[]>([]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadCompetitions() {
      try {
        const response = await fetch(apiUrl, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });

        const serverDateHeader = response.headers.get("date");
        const parsedHeaderMs = serverDateHeader ? Date.parse(serverDateHeader) : Number.NaN;
        const resolvedServerTime = Number.isFinite(parsedHeaderMs)
          ? new Date(parsedHeaderMs).toISOString()
          : fallbackServerTime;
        const serverOffsetMs = Number.isFinite(parsedHeaderMs)
          ? computeServerOffsetMs(parsedHeaderMs, Date.now())
          : fallbackServerOffsetMs;

        const body: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          setFetchState({
            kind: "error",
            requestKey,
            error: parseApiErrorResponse(response.status, body),
          });
          return;
        }

        const payload =
          typeof body === "object" && body !== null
            ? (body as Partial<CompetitionListResponse>)
            : null;
        const rawData: unknown = payload?.data;
        const items: readonly CompetitionCardItem[] = Array.isArray(rawData)
          ? (rawData as readonly CompetitionCardItem[])
          : [];
        const meta: PageMeta = payload?.meta ?? {
          page: page,
          size: size,
          total: items.length,
          totalPages: items.length === 0 ? 0 : 1,
        };

        setKnownUnits((prev) => {
          const next = new Map(prev);
          for (const item of items) {
            next.set(item.organizerUnit.id, item.organizerUnit);
          }
          return next;
        });

        setKnownFields((prev) => {
          const set = new Set(prev);
          for (const item of items) {
            if (item.field !== null && item.field.trim() !== "") {
              set.add(item.field.trim());
            }
          }
          return Array.from(set).sort((a, b) => a.localeCompare(b, "vi"));
        });

        setFetchState({
          kind: "ready",
          requestKey,
          items,
          meta,
          groups: payload?.groups ?? null,
          serverTime: resolvedServerTime,
          serverOffsetMs,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setFetchState({
          kind: "error",
          requestKey,
          error: {
            message: "Không thể kết nối tới máy chủ để tải danh sách cuộc thi.",
            hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
          },
        });
      }
    }

    void loadCompetitions();
    return () => controller.abort();
  }, [apiUrl, fallbackServerOffsetMs, fallbackServerTime, page, requestKey, size]);

  return { state, knownUnits, knownFields, retry: () => setRetryToken((prev) => prev + 1) };
}
