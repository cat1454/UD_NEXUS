"use client";
// Kho trạng thái của khung trò chuyện nổi. Khung ứng dụng (AppShell) nằm trong template của (portal) nên
// gắn lại sau mỗi lần chuyển trang; kho đặt ở phạm vi module để các khung đang mở vẫn còn nguyên, và
// lưu xuống sessionStorage để tải lại trang (F5) vẫn giữ khung nào mở, khung nào thu nhỏ.
import { useSyncExternalStore } from "react";

import {
  DOCK_ANIMATION_WINDOW_MS,
  DOCK_MEDIA_QUERY,
  DOCK_STORAGE_KEY,
  DOCK_TWO_WINDOWS_QUERY,
  EMPTY_DOCK,
  dockKey,
  dockReducer,
  parseDock,
  serializeDock,
  type DockAction,
  type DockConversationRef,
  type DockState,
} from "./dock-model";

let state: DockState = EMPTY_DOCK;
let hydrated = false;
/** Số khung nổi đang hiện trên màn hình (0 hoặc 1); danh sách chỉ mở vào khung nổi khi > 0. */
let activeDocks = 0;
/** Khóa của khung vừa được người dùng mở bằng tay: chuyển focus vào ô soạn tin một lần. */
let pendingFocus: string | null = null;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * Cuộc trò chuyện đã được xác nhận thuộc về người đang đăng nhập trong lần tải trang này (mở bằng tay
 * hoặc đã đọc được từ API). Mục đọc lại từ sessionStorage chưa hiện bí danh cho tới khi xác nhận, để
 * người khác đăng nhập trên cùng thẻ không thấy bí danh của tài khoản trước.
 */
const trustedKeys = new Set<string>();
const listeners = new Set<() => void>();

function readStorage(): DockState {
  try {
    return parseDock(window.sessionStorage.getItem(DOCK_STORAGE_KEY));
  } catch {
    return EMPTY_DOCK;
  }
}

function writeStorage(next: DockState) {
  try {
    if (next.entries.length === 0) window.sessionStorage.removeItem(DOCK_STORAGE_KEY);
    else window.sessionStorage.setItem(DOCK_STORAGE_KEY, serializeDock(next));
  } catch {
    // Chế độ riêng tư hoặc hết dung lượng: khung nổi vẫn chạy, chỉ không giữ được sau khi tải lại.
  }
}

function ensureHydrated() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  state = readStorage();
}

export function getDockState(): DockState {
  ensureHydrated();
  return state;
}

function getServerDockState(): DockState {
  return EMPTY_DOCK;
}

export function subscribeDock(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function dispatchDock(action: DockAction) {
  ensureHydrated();
  const next = dockReducer(state, action);
  if (next === state) return;
  state = next;
  // Số chưa đọc tính lại từ tin nhắn mỗi lần gắn khung, không cần lưu.
  if (action.type !== "unread" && action.type !== "settle" && typeof window !== "undefined")
    writeStorage(next);
  for (const listener of listeners) listener();
  const animating = next.entries.some((entry) => entry.changedAt !== 0 || entry.bumpedAt !== 0);
  if (animating && typeof window !== "undefined") {
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      dispatchDock({ type: "settle" });
    }, DOCK_ANIMATION_WINDOW_MS);
  }
}

export function useDockState(): DockState {
  return useSyncExternalStore(subscribeDock, getDockState, getServerDockState);
}

/** Thu một khung thành bong bóng mà không chuyển focus (khung đang che trang hoặc thiếu chỗ). */
export function minimizeDock(key: string) {
  dispatchDock({ type: "minimize", key, now: Date.now() });
}

/** Mở (hoặc đưa lên trước) một cuộc trò chuyện trong khung nổi và chuyển focus vào đó. */
export function openInDock(conversation: DockConversationRef) {
  trustedKeys.add(dockKey(conversation.kind, conversation.id));
  dispatchDock({ type: "open", conversation, now: Date.now() });
  pendingFocus = dockKey(conversation.kind, conversation.id);
  for (const listener of listeners) listener();
}

export function isDockTrusted(key: string): boolean {
  return trustedKeys.has(key);
}

export function trustDockEntry(key: string) {
  trustedKeys.add(key);
}

/** Lấy (một lần) yêu cầu chuyển focus vào khung `key`. */
export function takePendingFocus(key: string): boolean {
  if (pendingFocus !== key) return false;
  pendingFocus = null;
  return true;
}

/** Đặt yêu cầu focus cho khung hoặc bong bóng `key` (sau khi thu nhỏ hay mở lại bằng bàn phím). */
export function requestDockFocus(key: string) {
  pendingFocus = key;
}

export function markDockActive(active: boolean) {
  activeDocks = Math.max(0, activeDocks + (active ? 1 : -1));
}

function matchesDesktop(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(DOCK_MEDIA_QUERY).matches
  );
}

/** Danh sách kết nối gọi hàm này trước khi điều hướng: `true` thì mở trong khung nổi thay vì chuyển trang. */
export function isDockActive(): boolean {
  return activeDocks > 0 && matchesDesktop();
}

function subscribeDesktop(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(DOCK_MEDIA_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** `true` từ lg (1024 px) với chuột; luôn `false` khi render trên máy chủ. */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribeDesktop, matchesDesktop, () => false);
}

function subscribeTwoWindows(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(DOCK_TWO_WINDOWS_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** `true` khi màn hình đủ rộng cho hai khung mở cạnh nhau. */
export function useHasRoomForTwoWindows(): boolean {
  return useSyncExternalStore(
    subscribeTwoWindows,
    () =>
      typeof window.matchMedia !== "function" || window.matchMedia(DOCK_TWO_WINDOWS_QUERY).matches,
    () => true,
  );
}

/** Chỉ dùng trong kiểm thử: đưa kho về trạng thái ban đầu. */
export function resetDockForTests(next: DockState = EMPTY_DOCK) {
  state = next;
  hydrated = true;
  activeDocks = 0;
  pendingFocus = null;
  trustedKeys.clear();
  listeners.clear();
}
