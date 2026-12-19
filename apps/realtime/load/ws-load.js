/* global __ENV, __VU, open */
// Kịch bản k6 nói giao thức Engine.IO v4 / Socket.IO v5 thật với apps/realtime (namespace /drop):
//   mở WebSocket -> nhận khung open (sid, pingInterval) -> gửi 40/drop, -> nhận connect ack
//   -> join_room (ack) -> định kỳ send_message / sync_time -> trả pong cho mọi ping.
// Phân biệt: "WebSocket đã mở" (ud_ws_opened) và "phiên Socket.IO hoạt động" (ud_session_ready: đã nhận
// connect ack; ud_room_joined: đã vào phòng). Chạy qua apps/realtime/load/run.mjs, không chạy tay.
import ws from "k6/ws";
import { sleep } from "k6";
import { SharedArray } from "k6/data";
import { Counter, Rate, Trend } from "k6/metrics";

import {
  assertLocalTarget,
  encodeConnect,
  encodeDisconnect,
  encodeEvent,
  engineUrl,
  parseEngineFrame,
  parseOpen,
  parseSocketPacket,
  randomUuid,
  readStamp,
  stampText,
} from "./protocol.js";

const NSP = "/drop";
const TARGET = assertLocalTarget(
  __ENV.TARGET_URL || "http://host.docker.internal:31087",
  "TARGET_URL",
);
const ORIGIN = __ENV.ORIGIN || "http://localhost:3000";
const VUS = Number(__ENV.VUS || 10);
const HOLD_S = Number(__ENV.HOLD_S || 60);
const RAMP_S = Number(__ENV.RAMP_S || 10);
const MSG_INTERVAL_S = Number(__ENV.MSG_INTERVAL_S || 5);
const SYNC_INTERVAL_S = Number(__ENV.SYNC_INTERVAL_S || 10);
const ACK_TIMEOUT_MS = 10000;

const fixtures = new SharedArray("fixtures", () =>
  JSON.parse(open(__ENV.FIXTURES || "/out/fixtures.json")),
);

const wsOpened = new Counter("ud_ws_opened");
const engineOpenMs = new Trend("ud_engine_open_ms", true);
const sessionReadyMs = new Trend("ud_session_ready_ms", true);
const roomJoinedMs = new Trend("ud_room_joined_ms", true);
const sendAckMs = new Trend("ud_send_ack_ms", true);
const echoMs = new Trend("ud_message_echo_ms", true);
const peerMs = new Trend("ud_message_peer_ms", true);
const syncAckMs = new Trend("ud_sync_ack_ms", true);
const sessionOk = new Rate("ud_session_ok");
const joinOk = new Rate("ud_join_ok");
const sendOk = new Rate("ud_send_ok");
const connectError = new Counter("ud_connect_error");
const unexpectedClose = new Counter("ud_unexpected_close");
const wsError = new Counter("ud_ws_error");
const pingsAnswered = new Counter("ud_pings_answered");
const ackTimeouts = new Counter("ud_ack_timeouts");
const eventsReceived = new Counter("ud_events_received");

export const options = {
  scenarios: {
    sessions: {
      executor: "per-vu-iterations",
      vus: VUS,
      iterations: 1,
      maxDuration: `${RAMP_S + HOLD_S + 60}s`,
    },
  },
  thresholds: {
    // Mất ổn định thì dừng sớm: dưới 95% phiên hoạt động sau 15 giây, hoặc có kết nối rớt ngoài ý muốn.
    ud_session_ok: [{ threshold: "rate>0.95", abortOnFail: true, delayAbortEval: "15s" }],
    ud_unexpected_close: [
      { threshold: `count<${Math.max(1, Math.ceil(VUS * 0.02))}`, abortOnFail: true },
    ],
  },
};

function runSession(me, index) {
  const pending = {};
  let nextId = 1;
  let isIntentionalClose = false;
  let isRoomJoined = false;
  const t0 = Date.now();
  const stampOwner = index + 1;

  const res = ws.connect(
    engineUrl(TARGET),
    { headers: { Cookie: `ud_session=${me.token}`, Origin: ORIGIN } },
    (socket) => {
      const call = (event, body, onAck) => {
        const id = nextId++;
        pending[id] = { sentAt: Date.now(), onAck };
        socket.send(encodeEvent(NSP, id, event, body));
      };

      const onJoined = (ok, started) => {
        joinOk.add(ok);
        if (!ok) return;
        isRoomJoined = true;
        roomJoinedMs.add(Date.now() - started);
        // k6 ném lỗi với setTimeout(0) và VU chết như một lần rớt kết nối: độ lệch luôn từ 1 ms.
        const jitterMs = 1 + Math.floor(Math.random() * (MSG_INTERVAL_S * 1000 - 1));
        socket.setTimeout(() => {
          sendMessage();
          socket.setInterval(sendMessage, MSG_INTERVAL_S * 1000);
        }, jitterMs);
        socket.setInterval(syncTime, SYNC_INTERVAL_S * 1000);
      };

      const sendMessage = () => {
        call(
          "send_message",
          { roomId: me.roomId, clientMsgId: randomUuid(), text: stampText(stampOwner, Date.now()) },
          (reply, rtt) => {
            const ok = reply && reply.messageId !== undefined;
            sendOk.add(ok);
            if (ok) sendAckMs.add(rtt);
          },
        );
      };

      const syncTime = () =>
        call("sync_time", { roomId: me.roomId }, (reply, rtt) => {
          if (reply && reply.serverTime !== undefined) syncAckMs.add(rtt);
        });

      socket.on("open", () => wsOpened.add(1));

      socket.on("message", (frame) => {
        const engine = parseEngineFrame(frame);
        if (engine.type === "open") {
          parseOpen(engine.data);
          engineOpenMs.add(Date.now() - t0);
          socket.send(encodeConnect(NSP));
          return;
        }
        if (engine.type === "ping") {
          socket.send("3");
          pingsAnswered.add(1);
          return;
        }
        if (engine.type !== "message") return;

        const packet = parseSocketPacket(engine.data);
        if (packet.type === "CONNECT") {
          sessionOk.add(true);
          sessionReadyMs.add(Date.now() - t0);
          const started = Date.now();
          call("join_room", { roomId: me.roomId }, (reply) =>
            onJoined(reply && reply.roomId !== undefined, started),
          );
        } else if (packet.type === "CONNECT_ERROR") {
          sessionOk.add(false);
          connectError.add(1, {
            reason: String((packet.payload && packet.payload.message) || "unknown"),
          });
        } else if (packet.type === "ACK") {
          const entry = pending[packet.id];
          if (entry === undefined) return;
          delete pending[packet.id];
          entry.onAck(packet.payload && packet.payload[0], Date.now() - entry.sentAt);
        } else if (packet.type === "EVENT") {
          eventsReceived.add(1);
          if (packet.payload[0] !== "message_created") return;
          const stamp = readStamp(packet.payload[1] && packet.payload[1].text);
          if (stamp === null) return;
          (stamp.vu === stampOwner ? echoMs : peerMs).add(Date.now() - stamp.sentAt);
        }
      });

      socket.setInterval(() => {
        const now = Date.now();
        for (const id of Object.keys(pending)) {
          if (now - pending[id].sentAt <= ACK_TIMEOUT_MS) continue;
          delete pending[id];
          ackTimeouts.add(1);
        }
      }, 2000);

      socket.on("error", () => wsError.add(1));
      socket.on("close", () => {
        if (!isIntentionalClose) unexpectedClose.add(1);
      });

      socket.setTimeout(() => {
        isIntentionalClose = true;
        socket.send(encodeDisconnect(NSP));
        socket.close();
      }, HOLD_S * 1000);
    },
  );
  if (res === null || res.status !== 101) {
    sessionOk.add(false);
    if (res !== null) connectError.add(1, { reason: `http_${res.status}` });
  }
  return isRoomJoined;
}

export default function () {
  // Dàn đều thời điểm kết nối trong RAMP_S giây để đo kết nối ổn định thay vì một cú sốc.
  sleep(((__VU - 1) / VUS) * RAMP_S);
  runSession(fixtures[__VU - 1], __VU - 1);
}
