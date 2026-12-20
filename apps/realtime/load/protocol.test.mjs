import assert from "node:assert/strict";
import test from "node:test";

import {
  assertLocalTarget,
  encodeConnect,
  encodeEvent,
  engineUrl,
  hostOf,
  parseEngineFrame,
  parseOpen,
  parseSocketPacket,
  randomUuid,
  readStamp,
  stampText,
} from "./protocol.js";

test("hostOf reads the host from URLs with credentials, ports and IPv6", () => {
  assert.equal(hostOf("postgresql://u:p@localhost:25500/t87?schema=public"), "localhost");
  assert.equal(hostOf("redis://127.0.0.1:26087"), "127.0.0.1");
  assert.equal(hostOf("ws://[::1]:31087/x"), "[::1]");
  assert.equal(hostOf("not a url"), null);
});

test("assertLocalTarget refuses anything that is not local", () => {
  assert.doesNotThrow(() => assertLocalTarget("http://localhost:31087"));
  assert.doesNotThrow(() => assertLocalTarget("http://host.docker.internal:31087"));
  for (const bad of [
    "https://staging.danangtoiiu.live",
    "http://10.0.0.5:4001",
    "http://localhost.evil.com",
    "http://evil.com/@localhost",
    "garbage",
  ])
    assert.throws(() => assertLocalTarget(bad), /Từ chối chạy/, bad);
});

test("engineUrl builds the websocket transport URL", () => {
  assert.equal(
    engineUrl("http://localhost:31087/"),
    "ws://localhost:31087/socket.io/?EIO=4&transport=websocket",
  );
});

test("parses the Engine.IO open frame, ping and a Socket.IO connect ack", () => {
  const open = parseEngineFrame(
    '0{"sid":"abc","pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
  );
  assert.equal(open.type, "open");
  assert.deepEqual(parseOpen(open.data), {
    sid: "abc",
    pingInterval: 25000,
    pingTimeout: 20000,
    maxPayload: 1000000,
  });
  assert.equal(parseEngineFrame("2").type, "ping");
  const connect = parseSocketPacket(parseEngineFrame('40/drop,{"sid":"s1"}').data);
  assert.deepEqual(connect, { type: "CONNECT", nsp: "/drop", id: null, payload: { sid: "s1" } });
  const error = parseSocketPacket(parseEngineFrame('44/drop,{"message":"UNAUTHENTICATED"}').data);
  assert.equal(error.type, "CONNECT_ERROR");
  assert.equal(error.payload.message, "UNAUTHENTICATED");
});

test("encodes connect and events and parses acks and events with ids", () => {
  assert.equal(encodeConnect("/drop"), "40/drop,");
  assert.equal(encodeConnect("/"), "40");
  assert.equal(
    encodeEvent("/drop", 7, "sync_time", { roomId: "r" }),
    '42/drop,7["sync_time",{"roomId":"r"}]',
  );
  const ack = parseSocketPacket('3/drop,7[{"roomId":"r"}]');
  assert.deepEqual(ack, { type: "ACK", nsp: "/drop", id: 7, payload: [{ roomId: "r" }] });
  const event = parseSocketPacket('2/drop,["message_created",{"text":"hi"}]');
  assert.equal(event.type, "EVENT");
  assert.equal(event.id, null);
  assert.equal(event.payload[0], "message_created");
});

test("stamps round-trip and uuids look like v4", () => {
  assert.deepEqual(readStamp(stampText(12, 1700000000000)), { vu: 12, sentAt: 1700000000000 });
  assert.equal(readStamp("không có dấu"), null);
  assert.match(
    randomUuid(),
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
});
