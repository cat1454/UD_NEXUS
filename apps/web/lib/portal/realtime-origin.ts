/** Staging dùng proxy /socket.io/ cùng nguồn. Dev mặc định chạy hai cổng riêng. */
export function realtimeOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_REALTIME_URL;
  if (configured) return new URL(configured).origin;
  const origin = new URL(window.location.origin);
  if (
    process.env.NODE_ENV === "development" &&
    origin.port === "3000" &&
    ["localhost", "127.0.0.1"].includes(origin.hostname)
  ) {
    origin.port = "4001";
  }
  return origin.origin;
}
