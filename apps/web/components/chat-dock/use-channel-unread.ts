"use client";
// Danh sách Tin nhắn kèm số chưa đọc, dùng chung cho nút Tin nhắn trên thanh trên và nút ở khung nổi
// (T-367). Một socket `/connections` cho cả tab: mọi socket đã đăng nhập tự vào phòng riêng và nhận WS-22
// `channel_unread_changed` khi có tin mới cho mình hoặc khi mình vừa đọc ở tab khác; khi đó đọc lại
// API-62/API-53. Mất kết nối thì đọc lại khi tab hiện lại.
import { useSyncExternalStore } from "react";
import { io, type Socket } from "socket.io-client";

import { realtimeOrigin } from "@/lib/portal/realtime-origin";

import { loadLauncherData, type LauncherData } from "./launcher-data";

export interface ChannelUnreadState {
  readonly data?: LauncherData;
  readonly error?: string;
}

/** WS-22, cùng tên với CONNECTION_EVENTS.channelUnreadChanged của @ud-nexus/core. */
const UNREAD_EVENT = "channel_unread_changed";
/** Gộp nhiều WS-22 liền nhau (vd. bên kia gửi liên tiếp) thành một lần đọc lại. */
const REFRESH_DEBOUNCE_MS = 300;
/** Chưa nối được realtime sau chừng này thì vẫn đọc danh sách, để số chưa đọc không phụ thuộc vào Realtime. */
const FIRST_LOAD_FALLBACK_MS = 1_500;

let state: ChannelUnreadState = {};
const listeners = new Set<() => void>();
let socket: Socket | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let sequence = 0;
let hasRequestedList = false;

function emit() {
  for (const listener of listeners) listener();
}

async function load() {
  hasRequestedList = true;
  const seq = ++sequence;
  const next = await loadLauncherData();
  if (seq !== sequence) return;
  // Lỗi khi đã có dữ liệu thì giữ số cũ, lần sau đọc lại.
  state = next.error && state.data ? state : next;
  emit();
}

/** Đọc lại danh sách (có gộp); gọi sau khi mở danh sách hoặc vừa đánh dấu đã đọc trong tab này. */
export function refreshChannelUnread(): void {
  clearTimeout(timer);
  timer = setTimeout(() => void load(), REFRESH_DEBOUNCE_MS);
}

/**
 * Lần đọc đầu chờ nối xong: lúc đó socket đã vào phòng riêng nên không lỡ WS-22, và không phải đọc thêm lần nữa.
 * Các lần nối sau có thể đã lỡ WS-22 khi rớt mạng nên đọc lại.
 */
function handleConnect() {
  if (hasRequestedList) {
    refreshChannelUnread();
    return;
  }
  clearTimeout(timer);
  void load();
}

function handleVisibility() {
  if (document.visibilityState === "visible") refreshChannelUnread();
}

function start() {
  socket = io(`${realtimeOrigin()}/connections`, {
    transports: ["websocket"],
    withCredentials: true,
  });
  socket.on(UNREAD_EVENT, refreshChannelUnread);
  socket.on("connect", handleConnect);
  document.addEventListener("visibilitychange", handleVisibility);
  timer = setTimeout(() => void load(), FIRST_LOAD_FALLBACK_MS);
}

function stop() {
  clearTimeout(timer);
  document.removeEventListener("visibilitychange", handleVisibility);
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
  state = {};
  hasRequestedList = false;
  sequence += 1;
}

export function subscribeChannelUnread(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stop();
  };
}

const SERVER_SNAPSHOT: ChannelUnreadState = {};
const getSnapshot = () => state;
const getServerSnapshot = (): ChannelUnreadState => SERVER_SNAPSHOT;

export function useChannelUnread(): ChannelUnreadState {
  return useSyncExternalStore(subscribeChannelUnread, getSnapshot, getServerSnapshot);
}
