// Giao thức Engine.IO v4 / Socket.IO v5 ở mức khung văn bản, dùng chung cho k6 (goja) và Node.
// Không dùng API riêng của k6 hay Node trong tệp này để test bằng `node --test` được.

/** Máy chủ đích được phép: chỉ máy cục bộ. host.docker.internal là cách container k6 thấy máy chủ. */
export const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]", "host.docker.internal"];

/** Tên máy trong URL (http, ws, postgresql, redis...), không tính cổng và tài khoản; `null` nếu sai dạng. */
export function hostOf(url) {
  const match = /^[a-z][a-z0-9+.-]*:\/\/(?:[^/@?#]*@)?(\[[^\]]+\]|[^/:?#]+)/i.exec(String(url));
  return match ? match[1].toLowerCase() : null;
}

/** Ném lỗi nếu `url` không trỏ vào máy cục bộ. Trả lại `url` để dùng tiện. */
export function assertLocalTarget(url, label = "target") {
  const host = hostOf(url);
  if (host === null || !LOCAL_HOSTS.includes(host)) {
    throw new Error(
      `Từ chối chạy: ${label} phải là máy cục bộ (${LOCAL_HOSTS.join(", ")}), nhận "${host}".`,
    );
  }
  return url;
}

export const ENGINE = { open: "0", close: "1", ping: "2", pong: "3", message: "4", noop: "6" };
export const SIO = {
  connect: "0",
  disconnect: "1",
  event: "2",
  ack: "3",
  connectError: "4",
};
const SIO_NAMES = { 0: "CONNECT", 1: "DISCONNECT", 2: "EVENT", 3: "ACK", 4: "CONNECT_ERROR" };

/** URL WebSocket của Engine.IO. */
export function engineUrl(base) {
  const origin = String(base).replace(/^http/, "ws").replace(/\/+$/, "");
  return `${origin}/socket.io/?EIO=4&transport=websocket`;
}

/** Khung Engine.IO: `{ type, data }`; type là open/close/ping/pong/message/noop/unknown. */
export function parseEngineFrame(frame) {
  const text = String(frame);
  const names = { 0: "open", 1: "close", 2: "ping", 3: "pong", 4: "message", 6: "noop" };
  return { type: names[text[0]] ?? "unknown", data: text.slice(1) };
}

/** Khung open của Engine.IO: `{ sid, pingInterval, pingTimeout, maxPayload }`. */
export function parseOpen(data) {
  const body = JSON.parse(data);
  return {
    sid: body.sid,
    pingInterval: body.pingInterval,
    pingTimeout: body.pingTimeout,
    maxPayload: body.maxPayload,
  };
}

/** Gói Socket.IO (phần sau chữ số `4` của Engine.IO): `{ type, nsp, id, payload }`. */
export function parseSocketPacket(data) {
  const type = SIO_NAMES[data[0]] ?? "UNKNOWN";
  let rest = data.slice(1);
  let nsp = "/";
  if (rest[0] === "/") {
    const comma = rest.indexOf(",");
    nsp = comma < 0 ? rest : rest.slice(0, comma);
    rest = comma < 0 ? "" : rest.slice(comma + 1);
  }
  const idMatch = /^\d+/.exec(rest);
  const id = idMatch && (type === "EVENT" || type === "ACK") ? Number(idMatch[0]) : null;
  if (id !== null) rest = rest.slice(idMatch[0].length);
  return { type, nsp, id, payload: rest === "" ? undefined : JSON.parse(rest) };
}

const prefix = (nsp) => (nsp === "/" ? "" : `${nsp},`);

/** Gói CONNECT: `40/drop,`. */
export function encodeConnect(nsp) {
  return `${ENGINE.message}${SIO.connect}${prefix(nsp)}`;
}

/** Gói EVENT có id để nhận ack: `42/drop,7["join_room",{...}]`. */
export function encodeEvent(nsp, id, event, body) {
  return `${ENGINE.message}${SIO.event}${prefix(nsp)}${id}${JSON.stringify([event, body])}`;
}

/** Gói DISCONNECT: `41/drop,`. */
export function encodeDisconnect(nsp) {
  return `${ENGINE.message}${SIO.disconnect}${prefix(nsp)}`;
}

/** Tin nhắn thử mang số VU và mốc thời gian để đo độ trễ phát tin: `L:<vu>:<ms>`. */
export function stampText(vu, nowMs) {
  return `L:${vu}:${nowMs}`;
}

export function readStamp(text) {
  const match = /L:(\d+):(\d+)/.exec(String(text));
  return match ? { vu: Number(match[1]), sentAt: Number(match[2]) } : null;
}

/** UUID v4 ngẫu nhiên, đủ cho clientMsgId. */
export function randomUuid(random = Math.random) {
  const hex = (n) =>
    Array.from({ length: n }, () => Math.floor(random() * 16).toString(16)).join("");
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${(8 + Math.floor(random() * 4)).toString(16)}${hex(3)}-${hex(12)}`;
}
