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

let state: ChannelUnreadState = {};
const listeners = new Set<() => void>();
let socket: Socket | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let sequence = 0;

function emit() {
  for (const listener of listeners) listener();
}

async function load() {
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

function handleVisibility() {
  if (document.visibilityState === "visible") refreshChannelUnread();
}

function start() {
  socket = io(`${realtimeOrigin()}/connections`, {
    transports: ["websocket"],
    withCredentials: true,
  });
  socket.on(UNREAD_EVENT, refreshChannelUnread);
  // Kết nối lại sau khi rớt mạng có thể đã lỡ WS-22: đọc lại một lần.
  socket.on("connect", refreshChannelUnread);
  document.addEventListener("visibilitychange", handleVisibility);
  void load();
}

function stop() {
  clearTimeout(timer);
  document.removeEventListener("visibilitychange", handleVisibility);
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
  state = {};
  sequence += 1;
}

function subscribe(listener: () => void) {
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
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
