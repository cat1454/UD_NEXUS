"use client";
// Tải một danh sách có phân trang của Quản trị: giữ dữ liệu cũ khi tải lại, bỏ phản hồi của truy vấn đã
// đổi và lùi về trang cuối khi trang đang xem không còn dữ liệu.
import { useEffect, useState } from "react";

import { requestPortalJson, type ApiProblem, type PaginationMeta } from "@/lib/portal/api-client";

export interface PagedResponse<T> {
  readonly data: readonly T[];
  readonly meta: PaginationMeta;
}

interface ListState<T> {
  readonly key: string;
  readonly items: readonly T[];
  readonly meta: PaginationMeta | null;
  readonly error: ApiProblem | null;
  /** Đã từng tải thành công; chưa thì hiện khung xương thay vì câu trống. */
  readonly loaded: boolean;
}

export interface PagedList<T> {
  readonly items: readonly T[];
  readonly meta: PaginationMeta | null;
  readonly error: ApiProblem | null;
  readonly loaded: boolean;
  readonly loading: boolean;
  readonly reload: () => void;
}

export function usePagedList<T>(url: string, setPage: (page: number) => void): PagedList<T> {
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState<ListState<T> | null>(null);
  const key = `${url}#${reloadToken}`;

  useEffect(() => {
    let active = true;
    void requestPortalJson<PagedResponse<T>>(url).then((res) => {
      if (!active) return;
      if (!res.ok) {
        setState((prev) => ({
          key,
          items: prev?.items ?? [],
          meta: prev?.meta ?? null,
          error: res.problem,
          loaded: prev?.loaded ?? false,
        }));
        return;
      }
      const { data, meta } = res.data;
      if (data.length === 0 && meta.total > 0 && meta.page > meta.totalPages) {
        setPage(Math.max(1, meta.totalPages));
        return;
      }
      setState({ key, items: data, meta, error: null, loaded: true });
    });
    return () => {
      active = false;
    };
  }, [key, url, setPage]);

  return {
    items: state?.items ?? [],
    meta: state?.meta ?? null,
    error: state?.error ?? null,
    loaded: state?.loaded ?? false,
    loading: state?.key !== key,
    reload: () => setReloadToken((token) => token + 1),
  };
}
