"use client";

import Link, { type LinkProps } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { disablePushBeforeLogout } from "@/lib/push/client";

import type { Viewer } from "./navigation";
import { SymbolIcon } from "./symbol-icon";

interface Props {
  viewer: Viewer;
  href: (url: string) => LinkProps<string>["href"];
  /** Đang ở Hồ sơ: đánh dấu nút tài khoản như mục đang chọn. */
  current: boolean;
  /** Bản xem trước ở /design-system/shell không gọi API đăng xuất. */
  isPreview: boolean;
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/u).filter(Boolean);
  const first = Array.from(words[0] ?? "?")[0] ?? "?";
  const last = words.length > 1 ? (Array.from(words[words.length - 1]!)[0] ?? "") : "";
  return (first + last).toLocaleUpperCase("vi-VN");
}

/** Nhãn vai trò hệ thống trên nút tài khoản. */
export function roleLabel(viewer: Viewer): string {
  if (viewer.suspended) return "Tài khoản bị hạn chế";
  if (viewer.system === "ADMIN") return "Quản trị viên";
  if (viewer.system === "STAFF") return "Cán bộ, giảng viên";
  return "Sinh viên";
}

/** API-04 lấy mã CSRF rồi API-05 thu hồi phiên. Phiên đã hết (401) cũng coi như đã đăng xuất. */
async function logout(): Promise<boolean> {
  const session = await fetch("/api/v1/auth/session", {
    cache: "no-store",
    headers: { accept: "application/json" },
  });
  if (session.status === 401) {
    await disablePushBeforeLogout(null);
    return true;
  }
  if (!session.ok) return false;
  const body = (await session.json()) as { csrfToken?: unknown };
  if (typeof body.csrfToken !== "string") return false;
  await disablePushBeforeLogout(body.csrfToken);
  const response = await fetch("/api/v1/auth/logout", {
    method: "POST",
    cache: "no-store",
    headers: { "x-csrf-token": body.csrfToken },
  });
  return response.ok || response.status === 401;
}

const ITEM =
  "flex min-h-touch w-full items-center gap-2 rounded-md px-3 text-left text-sm font-medium hover:bg-surface-sunken";

export function AccountMenu({ viewer, href, current, isPreview }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const onAppeals =
    !isPreview && (pathname === "/me/appeals" || pathname.startsWith("/me/appeals/"));
  const onPrivacy = !isPreview && pathname === "/me/privacy";
  const onProfile = current && !onAppeals && !onPrivacy;
  const [openedPath, setOpenedPath] = useState<string | null>(null);
  const open = openedPath === pathname;
  const setOpen = (next: boolean | ((value: boolean) => boolean)) => {
    setOpenedPath((prev) => {
      const resolved = typeof next === "function" ? next(prev === pathname) : next;
      return resolved ? pathname : null;
    });
  };
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpenedPath(null);
    }
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  async function onLogout() {
    if (isPreview) {
      setOpen(false);
      return;
    }
    setState("busy");
    try {
      if (await logout()) {
        // Về trang chủ rồi tải lại phần máy chủ để khung và trang đọc lại phiên (lúc này không còn).
        setOpen(false);
        setState("idle");
        router.push("/");
        router.refresh();
        return;
      }
    } catch {
      // Lỗi mạng: báo ngay trong menu để người dùng thử lại.
    }
    setState("failed");
  }

  const displayName = viewer.displayName?.trim() || "";
  const name = displayName || "Tài khoản";
  const label = roleLabel(viewer);
  return (
    <div
      ref={root}
      className="relative min-w-0"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <button
        ref={toggle}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className={`flex min-h-touch max-w-full min-w-touch items-center justify-center gap-2 rounded-full p-1 text-left text-sm font-medium transition-colors duration-(--duration-fast) min-[832px]:pr-3 ${open || current ? "bg-primary-subtle text-primary ring-1 ring-primary/30" : "bg-surface-sunken hover:bg-primary-subtle"}`}
      >
        <span
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/12 text-xs font-semibold text-primary"
        >
          {displayName ? initials(name) : <SymbolIcon name="profile" size={18} />}
        </span>
        <span className="sr-only">Tài khoản </span>
        {/* 768–831 px chỉ hiện chữ cái đầu như điện thoại: mục chính đã chiếm hết chỗ của tên. */}
        <span className="hidden min-w-0 min-[832px]:flex min-[832px]:flex-col">
          <span className="max-w-28 truncate text-sm leading-tight font-semibold text-text lg:max-w-36">
            {name}
          </span>
          <span className="max-w-28 truncate text-xs leading-tight font-normal text-muted lg:max-w-36">
            {label}
          </span>
        </span>
        <span className="sr-only min-[832px]:hidden">
          {name}, {label}
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="hidden size-3.5 shrink-0 text-muted min-[832px]:block"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      {open && (
        <>
          {/* Nền mờ chỉ để chạm ra ngoài trên điện thoại; bàn phím đóng bằng Escape. */}
          <div
            aria-hidden="true"
            onClick={() => {
              setOpen(false);
              toggle.current?.focus();
            }}
            className="fixed inset-0 z-20 bg-black/30 md:hidden"
          />
          <div
            id={panelId}
            className="z-30 rounded-lg border border-border bg-surface p-1 shadow-md max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:rounded-b-none max-md:rounded-t-xl max-md:p-3 max-md:pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:absolute md:right-0 md:mt-2 md:w-64"
          >
            <p className="px-3 py-2 text-sm">
              <span className="block truncate font-semibold text-text">{name}</span>
              <span className="block text-muted">{label}</span>
            </p>
            <ul className="border-t border-border pt-1">
              {!viewer.suspended && (
                <li>
                  <Link
                    href={href("/me")}
                    prefetch={false}
                    onClick={() => setOpen(false)}
                    aria-current={onProfile ? "page" : undefined}
                    className={`${ITEM} aria-[current]:text-primary`}
                  >
                    <SymbolIcon name="profile" />
                    Hồ sơ của tôi
                  </Link>
                </li>
              )}
              <li>
                <Link
                  href={href("/me/appeals")}
                  prefetch={false}
                  onClick={() => setOpen(false)}
                  aria-current={onAppeals ? "page" : undefined}
                  className={`${ITEM} aria-[current]:text-primary`}
                >
                  <SymbolIcon name="feed" />
                  Xử lý vi phạm và khiếu nại
                </Link>
              </li>
              <li>
                <Link
                  href={href(viewer.suspended ? "/privacy" : "/me/privacy")}
                  prefetch={false}
                  onClick={() => setOpen(false)}
                  aria-current={onPrivacy ? "page" : undefined}
                  className={`${ITEM} aria-[current]:text-primary`}
                >
                  <SymbolIcon name="feed" />
                  {viewer.suspended ? "Chính sách dữ liệu cá nhân" : "Quyền dữ liệu cá nhân"}
                </Link>
              </li>
              <li className="mt-1 border-t border-border pt-1">
                <button
                  type="button"
                  onClick={() => void onLogout()}
                  disabled={state === "busy"}
                  className={`${ITEM} text-danger disabled:cursor-wait disabled:bg-surface-sunken disabled:text-muted`}
                >
                  <SymbolIcon name="login" />
                  {state === "busy" ? "Đang đăng xuất…" : "Đăng xuất"}
                </button>
              </li>
            </ul>
            {state === "failed" && (
              <p role="alert" className="px-3 py-2 text-sm text-danger">
                Chưa đăng xuất được. Kiểm tra kết nối rồi thử lại.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
