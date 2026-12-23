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

/** Trang API-16 mà máy chủ đã đọc sẵn khi dựng trang (T-504). */
export interface InitialCompetitionList {
  readonly apiUrl: string;
  readonly body: CompetitionListResponse;
}

export interface CompetitionListOptions {
  readonly page: number;
  readonly size: number;
  readonly initialServerTime: string;
  readonly initialList?: InitialCompetitionList | undefined;
}

function mergeUnits(
  known: ReadonlyMap<string, CompetitionOrganizerUnit>,
  items: readonly CompetitionCardItem[],
): ReadonlyMap<string, CompetitionOrganizerUnit> {
  const next = new Map(known);
  for (const item of items) next.set(item.organizerUnit.id, item.organizerUnit);
  return next;
}

function mergeFields(
  known: readonly string[],
  items: readonly CompetitionCardItem[],
): readonly string[] {
  const fields = new Set(known);
  for (const item of items) {
    const field = item.field?.trim() ?? "";
    if (field !== "") fields.add(field);
  }
  return Array.from(fields).sort((a, b) => a.localeCompare(b, "vi"));
}

/**
 * Tải một trang API-16; mỗi `apiUrl` là một lượt tải, phản hồi cũ bị bỏ qua.
 * Có `initialList` thì hiện ngay danh sách đó, rồi vẫn tải lại một lần để số liệu và giờ máy chủ luôn mới
 * (nút Quay lại của trình duyệt có thể dùng lại trang đã dựng từ trước).
 */
export function useCompetitionList(
  apiUrl: string,
  { page, size, initialServerTime, initialList }: CompetitionListOptions,
) {
  const [retryToken, setRetryToken] = useState(0);
  const [fallbackServerTime] = useState(initialServerTime);
  const [fallbackServerOffsetMs] = useState(() =>
    computeServerOffsetMs(initialServerTime, Date.now()),
  );
  const requestKey = `${apiUrl}#${retryToken}`;
  const [fetchState, setFetchState] = useState<CompetitionListState>(() =>
    initialList === undefined
      ? { kind: "loading", requestKey: "" }
      : {
          kind: "ready",
          requestKey: `${initialList.apiUrl}#0`,
          items: initialList.body.data,
          meta: initialList.body.meta,
          groups: initialList.body.groups ?? null,
          serverTime: fallbackServerTime,
          serverOffsetMs: fallbackServerOffsetMs,
        },
  );
  const state: CompetitionListState =
    fetchState.requestKey === requestKey ? fetchState : { kind: "loading", requestKey };

  // Lưu danh sách đơn vị & lĩnh vực đã gặp để bộ lọc không bị trống khi kết quả lọc bằng 0.
  const [knownUnits, setKnownUnits] = useState(() =>
    mergeUnits(new Map(), initialList?.body.data ?? []),
  );
  const [knownFields, setKnownFields] = useState(() =>
    mergeFields([], initialList?.body.data ?? []),
  );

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

        setKnownUnits((prev) => mergeUnits(prev, items));
        setKnownFields((prev) => mergeFields(prev, items));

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
