"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { ToastRegion } from "@/components/ui/action-error";
import { AccountMenu } from "./account-menu";
import { BrandLogo } from "./brand-logo";
import {
  brandHomePath,
  isFocusScreen,
  matches,
  navigation,
  type Destination,
  type Viewer,
} from "./navigation";
import { SiteFooter } from "./site-footer";
import { MessagesMenu } from "./messages-menu";
import { SymbolIcon } from "./symbol-icon";

interface Props {
  viewer: Viewer | null;
  children: ReactNode;
  // Chỉ dùng trong bản xem trước tách biệt ở /design-system/shell.
  previewPath?: string;
}

/**
 * Đường dẫn khung đã hiển thị gần nhất trong tab. Để ở phạm vi module vì khung remount khi đổi trang
 * con (template có key theo segment con), ref sẽ mất giá trị cũ. Tải lại cả trang thì về `null`.
 */
let shownPath: string | null = null;
/** `viewer` đang hiển thị lúc gọi tải lại. Mỗi phản hồi của máy chủ tạo một đối tượng mới. */
let staleViewer: Viewer | null = null;

/**
 * Máy chủ không render lại template của (portal) khi chuyển giữa các trang con, còn Back/Forward lấy
 * bản đã lưu của router, nên quyền trong khung có thể cũ (vd. vừa bị thu hồi grant). Sau mỗi lần đổi
 * đường dẫn, tải lại phần máy chủ để menu và trang theo quyền hiện tại. Bản xem trước không đọc tài khoản.
 *
 * Trả về `true` từ lần vẽ đầu ở đường dẫn mới đến khi có `viewer` mới: trong lúc đó các mục theo grant
 * chưa được xác nhận nên phải khóa. So đối tượng `viewer` thay vì dùng `useTransition`: cập nhật state
 * giữa lúc tải lại làm React gỡ `<title>` của trang 404 mà Next đang tải.
 */
function useFreshViewer(viewer: Viewer | null, pathname: string, isPreview: boolean): boolean {
  const router = useRouter();
  // Effect chạy sau lần vẽ đầu, nên phải tự nhận ra đường dẫn vừa đổi để menu cũ không kịp hiện.
  const hasMoved = shownPath !== null && shownPath !== pathname;
  useEffect(() => {
    if (isPreview) return;
    const previous = shownPath;
    shownPath = pathname;
    if (previous === null || previous === pathname) return;
    staleViewer = viewer;
    router.refresh();
  }, [isPreview, pathname, router, viewer]);
  return !isPreview && viewer !== null && (hasMoved || viewer === staleViewer);
}

// Khung chờ giữ đúng kích thước mục thật (chữ ẩn bằng `invisible`), hoạt ảnh < 5 giây như LoadingSkeleton.
const PENDING = "animate-[pulse_1.5s_ease-in-out_3] motion-reduce:animate-none";
const SWITCHER =
  "flex min-h-touch w-fit items-center gap-2 rounded-md border border-border bg-surface px-3 hover:bg-primary-subtle text-sm font-medium max-md:ml-auto";

export function AppShell({ viewer, children, previewPath }: Props) {
  const [unreadCount, setUnreadCount] = useState(0);
  const notificationCountEventSeq = useRef(0);
  useEffect(() => {
    if (!viewer || viewer.suspended || previewPath !== undefined) return;
    const controller = new AbortController();
    const eventSeqAtRequest = notificationCountEventSeq.current;
    fetch("/api/v1/notifications?unreadOnly=true&page=1&size=1", {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) =>
        response.ok ? (response.json() as Promise<{ unreadCount: number }>) : null,
      )
      .then((data) => {
        if (data && notificationCountEventSeq.current === eventSeqAtRequest)
          setUnreadCount(data.unreadCount);
      })
      .catch(() => {});
    const sync = (event: Event) => {
      const { detail } = event as CustomEvent<unknown>;
      if (typeof detail === "number" && Number.isFinite(detail)) {
        notificationCountEventSeq.current += 1;
        setUnreadCount(Math.max(0, Math.floor(detail)));
      }
    };
    window.addEventListener("ud:notification-count", sync);
    return () => {
      controller.abort();
      window.removeEventListener("ud:notification-count", sync);
    };
  }, [viewer, previewPath]);
  const pathname = usePathname();
  const isPending = useFreshViewer(viewer, pathname, previewPath !== undefined);
  const path = previewPath ?? pathname;
  const { choices, current, mobile, isStudent, active, sidebar, bell, profile } = navigation(
    viewer,
    path,
  );
  const badgeCount = viewer && !viewer.suspended && previewPath === undefined ? unreadCount : 0;
  // Thanh trên dính trên các trang thường (ẩn dính ở màn tập trung chat/soạn bài để chừa tối đa khung nhìn).
  const landing = !viewer && path === "/";
  // Trang của khách nới rộng trên màn lớn; không gian làm việc giữ bề rộng cũ.
  // Không gian có thanh bên cần bề ngang cho bảng và khung xem trước.
  const maxWidth = viewer
    ? sidebar
      ? "max-w-[1440px]"
      : "max-w-[1232px]"
    : "max-w-[1232px] 2xl:max-w-[1392px]";
  const focused = isFocusScreen(path);
  const stickyHeader = !focused;
  const scrolled = useScrolled(stickyHeader);
  const href = (url: string) =>
    previewPath === undefined
      ? { pathname: url }
      : { pathname: "/design-system/shell", query: { path: url } };
  // Sinh viên và không gian không có thanh bên: mục chính chỉ hiện biểu tượng trên máy tính (từ md), có
  // tên ẩn cho trình đọc màn hình, chú thích khi rê chuột hoặc focus, và nhãn ngắn trên thiết bị cảm ứng.
  // Một không gian: một hàng từ md (căn giữa thật bằng lưới 3 cột từ lg). Có nút đổi không gian: một hàng từ xl.
  const iconNav = viewer !== null && !sidebar;
  const isSignedInActive = viewer !== null && !viewer.suspended;
  // Chọn giao diện sau đăng nhập trong app/signed-in.css; khách và trang đăng nhập không có.
  const signedInUi =
    isSignedInActive && path !== "/login" ? (sidebar ? "workspace" : "student") : undefined;
  const tipsHidden = useEscDismiss(isSignedInActive);
  const oneRowFrom = choices.length === 1 ? "md" : "xl";
  const centerGrid = iconNav && oneRowFrom === "md";
  // Không gian khác không gian cá nhân đều đến từ vai trò hoặc grant, có thể vừa bị thu hồi.
  const isLocked = isPending && sidebar;
  function itemLink(item: Destination, compact = false) {
    if (isLocked)
      return (
        <span
          key={item.href}
          aria-hidden="true"
          className={`flex min-h-touch min-w-0 items-center rounded-md bg-surface-sunken ${PENDING} ${compact ? "m-1 flex-1 flex-col justify-center gap-1 px-0.5 py-1 text-center text-xs leading-4" : "gap-2 px-3 text-sm"}`}
        >
          <span className="invisible flex">
            <SymbolIcon name={item.icon} />
          </span>
          <span className="invisible">{compact ? (item.short ?? item.label) : item.label}</span>
        </span>
      );
    const selected = active === item;
    if (iconNav && !compact)
      return (
        <Link
          key={item.href}
          href={href(item.href)}
          data-perch="nav"
          prefetch={false}
          aria-current={selected ? (path === item.href ? "page" : "location") : undefined}
          onMouseEnter={tipsHidden.reset}
          onFocus={tipsHidden.reset}
          className={`group/nav relative flex min-h-12 min-w-16 flex-col items-center justify-center gap-0.5 rounded-md px-2 py-1.5 transition-colors duration-(--duration-fast) hover:bg-surface-sunken focus-visible:-outline-offset-4 after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:rounded-full ${selected ? "text-primary after:bg-primary" : "text-muted hover:text-text after:bg-transparent"}`}
        >
          <SymbolIcon name={item.icon} size={24} />
          <span className="sr-only">{item.label}</span>
          <span
            aria-hidden="true"
            className="hidden text-xs leading-tight whitespace-nowrap [@media(hover:none)]:block"
          >
            {item.href === "/research" ? item.label : (item.short ?? item.label)}
          </span>
          <span
            aria-hidden="true"
            data-nav-tip=""
            className={`pointer-events-none absolute top-full left-1/2 z-(--z-dropdown) mt-2 -translate-x-1/2 rounded-sm bg-cta px-2 py-1 text-sm font-medium whitespace-nowrap text-white opacity-0 shadow-md transition-opacity duration-(--duration-fast) [@media(hover:none)]:hidden ${tipsHidden.hidden ? "invisible" : "group-hover/nav:opacity-100 group-focus-visible/nav:opacity-100"}`}
          >
            {item.label}
          </span>
        </Link>
      );
    return (
      <Link
        key={item.href}
        href={href(item.href)}
        data-perch="nav"
        prefetch={false}
        aria-current={selected ? (path === item.href ? "page" : "location") : undefined}
        className={
          item.icon === "login"
            ? "flex min-h-touch items-center gap-2 rounded-md bg-primary px-3 md:ml-3 md:px-5 text-sm font-semibold text-white shadow-sm hover:bg-primary-hover"
            : `flex min-h-touch min-w-0 items-center hover:bg-primary-subtle hover:text-primary focus-visible:-outline-offset-4 ${compact ? "flex-1 flex-col justify-center gap-1 border-t-[3px] px-0.5 py-2 text-center text-xs leading-4" : `gap-2 rounded-md px-3 text-sm ${sidebar ? "lg:rounded-l-none lg:border-l-4" : ""}`} ${selected ? "border-primary bg-primary-subtle font-semibold text-primary" : "border-transparent font-medium text-muted"}`
        }
      >
        <span className={compact || sidebar || !viewer ? "flex" : "hidden xl:flex"}>
          <SymbolIcon name={item.icon} />
        </span>
        <span>{compact ? (item.short ?? item.label) : item.label}</span>
      </Link>
    );
  }
  const switcherLabel = (
    <>
      <SymbolIcon name="grid" />
      <span className="sr-only md:not-sr-only">Không gian làm việc</span>
      {/* Luôn ghi tên không gian (cả trên điện thoại) để biết đang ở đâu, không chỉ một biểu tượng. */}
      <span className="text-primary">{current.label}</span>
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="size-3.5 shrink-0 text-muted"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 6l4 4 4-4" />
      </svg>
    </>
  );
  return (
    <div data-ui={signedInUi} className="flex min-h-dvh flex-col overflow-x-clip">
      <a
        href="#noi-dung"
        className="sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:not-sr-only focus:rounded-md focus:bg-surface focus:p-3"
      >
        Bỏ qua điều hướng
      </a>
      <header
        data-scrolled={stickyHeader ? scrolled : undefined}
        className={
          stickyHeader
            ? "sticky top-0 z-(--z-dropdown) border-b border-border bg-surface/95 backdrop-blur-md transition-shadow duration-(--duration-base) data-[scrolled=true]:shadow-sm"
            : "relative z-(--z-dropdown) border-b border-border bg-surface"
        }
      >
        {/* Giữ một chiều cao khi cuộn: thanh trên co lại thì trình duyệt bù vị trí cuộn về dưới ngưỡng, thanh
            lại giãn ra và cả trang rung liên tục. */}
        <div
          className={`mx-auto flex ${landing ? "min-h-14" : "min-h-16"} ${maxWidth} flex-wrap items-center justify-between gap-2 px-4 py-1.5 ${centerGrid ? "md:flex-nowrap lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]" : ""}`}
        >
          <Link
            href={href(brandHomePath(viewer))}
            aria-current={isSignedInActive && path === "/home" ? "page" : undefined}
            onMouseEnter={isSignedInActive ? tipsHidden.reset : undefined}
            onFocus={isSignedInActive ? tipsHidden.reset : undefined}
            className="group/brand relative inline-flex min-h-touch items-center justify-self-start rounded-md hover:opacity-85"
          >
            <BrandLogo dense={viewer !== null} />
            {isSignedInActive && <span className="sr-only"> — Trang chủ</span>}
            {isSignedInActive && (
              <span
                aria-hidden="true"
                data-nav-tip=""
                className={`pointer-events-none absolute top-full left-0 z-(--z-dropdown) mt-2 rounded-sm bg-cta px-2 py-1 text-sm font-medium whitespace-nowrap text-white opacity-0 shadow-md transition-opacity duration-(--duration-fast) [@media(hover:none)]:hidden ${tipsHidden.hidden ? "invisible" : "group-hover/brand:opacity-100 group-focus-visible/brand:opacity-100"}`}
              >
                Trang chủ
              </span>
            )}
          </Link>
          {/* Mục chính chỉ có biểu tượng, nằm giữa thanh trên. Khi có nút đổi không gian, dưới xl mục chính
              xuống hàng riêng ngay dưới cho đủ chỗ. */}
          {iconNav && (
            <nav
              aria-label="Điều hướng chính"
              aria-busy={isLocked || undefined}
              className={`hidden flex-1 items-center justify-center gap-2 ${oneRowFrom === "md" ? "md:flex lg:justify-self-center" : "min-w-0 xl:flex"}`}
            >
              {current.items.map((item) => itemLink(item))}
            </nav>
          )}
          {/* Dưới md, menu mở nằm trong luồng và đẩy nội dung xuống, không đè lên tab bên dưới. Khi mục chính
              nằm cùng hàng, thiếu chỗ thì tên tài khoản co lại chứ thanh trên không xuống hàng. */}
          <div
            className={`flex min-w-0 flex-wrap items-center justify-end gap-1.5 justify-self-end max-md:has-[details[open]]:basis-full ${centerGrid ? "max-w-full md:flex-nowrap" : ""}`}
          >
            {!viewer && (
              <>
                <div className="md:hidden">
                  {current.items
                    .filter((item) =>
                      path === "/login" ? item.icon === "home" : item.icon === "login",
                    )
                    .map((item) => itemLink(item))}
                </div>
                <nav aria-label="Điều hướng chính" className="hidden gap-2 md:flex">
                  {current.items.map((item) => itemLink(item))}
                </nav>
              </>
            )}
            {choices.length > 1 && isPending && (
              <div data-testid="workspace-pending" className={`${SWITCHER} ${PENDING}`}>
                <span className="sr-only">Đang cập nhật quyền truy cập</span>
                <span aria-hidden="true" className="invisible flex items-center gap-2">
                  {switcherLabel}
                </span>
              </div>
            )}
            {choices.length > 1 && !isPending && (
              <details
                key={path}
                className="relative min-w-0 max-md:open:order-last max-md:open:basis-full"
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.currentTarget.open = false;
                    event.currentTarget.querySelector("summary")?.focus();
                  }
                }}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget))
                    event.currentTarget.open = false;
                }}
              >
                <summary className={`${SWITCHER} cursor-pointer list-none`}>
                  {switcherLabel}
                </summary>
                <nav
                  aria-label="Không gian làm việc"
                  className="absolute right-0 z-20 mt-2 w-56 max-w-[calc(100vw-6rem)] rounded-md border border-border bg-surface p-1 shadow-md max-md:static max-md:w-full max-md:max-w-none max-md:shadow-none"
                >
                  {choices.map((choice) => (
                    <Link
                      key={choice.home}
                      onClick={(event) => {
                        const menu = event.currentTarget.closest("details");
                        if (menu) menu.open = false;
                      }}
                      href={href(choice.home)}
                      prefetch={false}
                      aria-current={choice === current ? "true" : undefined}
                      className="flex min-h-touch items-center rounded-md px-3 text-sm hover:bg-surface-sunken aria-[current]:bg-primary-subtle aria-[current]:font-semibold aria-[current]:text-primary"
                    >
                      {choice.label}
                    </Link>
                  ))}
                </nav>
              </details>
            )}
            {isStudent && (
              <MessagesMenu
                href={href}
                current={matches(path, "/connections") || matches(path, "/saved-connections")}
              />
            )}
            {bell && (
              <Link
                href={href(bell.href)}
                prefetch={false}
                aria-label={`${bell.label}${badgeCount ? `, ${badgeCount} chưa đọc` : ""}`}
                aria-current={matches(path, bell.href) ? "page" : undefined}
                className={`relative inline-flex min-h-touch min-w-touch shrink-0 items-center justify-center rounded-full hover:bg-primary-subtle hover:text-primary ${matches(path, bell.href) ? "bg-primary-subtle text-primary" : "bg-surface-sunken"}`}
              >
                <SymbolIcon name="bell" />
                {badgeCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 min-w-5 rounded-full bg-danger px-1 text-center text-xs leading-5 font-semibold text-white ring-2 ring-surface"
                  >
                    {badgeCount > 99 ? "99+" : badgeCount}
                  </span>
                )}
              </Link>
            )}
            {viewer && (
              <>
                <span
                  aria-hidden="true"
                  className="mx-1 hidden h-6 w-px shrink-0 bg-border md:block"
                />
                <AccountMenu
                  viewer={viewer}
                  href={href}
                  current={profile !== null && matches(path, profile.href)}
                  isPreview={previewPath !== undefined}
                />
              </>
            )}
          </div>
        </div>
      </header>
      {iconNav && oneRowFrom === "xl" && (
        // Hàng mục chính từ md tới trước xl khi có nút đổi không gian: kẻ hết chiều ngang như thanh trên.
        <div className="hidden border-b border-border bg-surface md:block xl:hidden">
          <nav
            aria-label="Điều hướng chính"
            aria-busy={isLocked || undefined}
            className="mx-auto flex max-w-[1232px] flex-wrap items-center justify-center gap-2 px-4 py-1.5"
          >
            {current.items.map((item) => itemLink(item))}
          </nav>
        </div>
      )}
      <div
        className={`mx-auto w-full ${maxWidth} flex-1 px-4 ${!landing ? "min-h-[calc(100dvh-4rem)]" : ""} ${sidebar ? "lg:grid lg:grid-cols-[216px_minmax(0,1fr)] lg:gap-8" : ""}`}
      >
        {viewer && sidebar && (
          <nav
            aria-label="Điều hướng chính"
            aria-busy={isLocked || undefined}
            /* Từ lg: cột trắng dính theo màn hình, nền kéo hết sang mép trái cửa sổ. */
            className="hidden flex-wrap gap-1 border-b border-border py-3 md:flex lg:sticky lg:top-16 lg:h-[calc(100dvh-4rem)] lg:flex-col lg:flex-nowrap lg:border-r lg:border-b-0 lg:bg-surface lg:pt-7 lg:pr-4 lg:shadow-[0_0_0_100vmax_var(--color-surface)] lg:[clip-path:inset(0_0_0_-100vmax)]"
          >
            <p className="hidden px-3 pb-3 text-base font-semibold lg:block">
              <span className={isLocked ? "invisible" : undefined}>{current.label}</span>
            </p>
            {current.items.map((item) => itemLink(item))}
          </nav>
        )}
        <main
          id="noi-dung"
          tabIndex={-1}
          className="min-w-0 py-5 md:py-8 max-md:[&_:focus]:scroll-mb-24"
        >
          {children}
        </main>
      </div>
      <nav
        aria-label="Điều hướng chính"
        aria-busy={isLocked || undefined}
        className={`flex border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden ${focused ? "hidden" : path === "/login" ? "" : landing ? "fixed inset-x-0 bottom-0 z-10" : "sticky bottom-0 z-10"}`}
      >
        {mobile.filter((item) => item.icon !== "login").map((item) => itemLink(item, true))}
      </nav>
      {/* Chân trang đứng sau thanh điều hướng dính đáy trên mobile: chỉ hiện cho khách chưa đăng nhập
          để các trang chức năng đã đăng nhập trải kín màn hình như ứng dụng. */}
      {!viewer && <SiteFooter isGuest href={href} />}
      {/* Trang chủ khách dài: thanh dưới đáy cố định theo màn hình thay vì dính, để khi cuộn tới cuối
          nó không nằm lơ lửng giữa nội dung và chân trang. Khoảng trống này giữ chân trang không bị che. */}
      {landing && (
        <div aria-hidden="true" className="h-[calc(4rem+env(safe-area-inset-bottom))] md:hidden" />
      )}
      <ToastRegion />
    </div>
  );
}

/**
 * Chú thích hiện khi rê chuột hoặc focus phải tắt được bằng Esc mà không phải dời chuột hay focus (WCAG
 * 1.4.13). Esc ẩn mọi chú thích; rê vào hoặc focus một mục khác thì hiện lại.
 */
function useEscDismiss(enabled: boolean): { readonly hidden: boolean; readonly reset: () => void } {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!enabled) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHidden(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [enabled]);
  return { hidden: enabled && hidden, reset: () => setHidden(false) };
}

/** `true` khi trang đã cuộn khỏi đầu; chỉ theo dõi khi `enabled`. */
function useScrolled(enabled: boolean): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const sync = () => setScrolled(window.scrollY > 8);
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    return () => window.removeEventListener("scroll", sync);
  }, [enabled]);
  return enabled && scrolled;
}
