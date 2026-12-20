import { once } from "node:events";
import { createServer, type Socket } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { scanWithClamAv } from "./clamav";

const bytes = Buffer.alloc(70_000, 0x41);
const commandBytes = Buffer.byteLength("zINSTREAM\0");
const requestBytes = commandBytes + bytes.byteLength + 3 * 4;
const cleanFrame = "stream: OK\0";
let stop: (() => Promise<void>) | undefined;

afterEach(async () => {
  await stop?.();
  stop = undefined;
});

async function scanner(respond: (socket: Socket) => void) {
  let request = Buffer.alloc(0);
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.on("data", (chunk: Buffer) => {
      request = Buffer.concat([request, chunk]);
      if (request.byteLength === requestBytes) respond(socket);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing scanner address");
  stop = async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  };
  return {
    scan: (timeoutMs = 1000) =>
      scanWithClamAv(
        (async function* () {
          await Promise.resolve();
          yield bytes;
        })(),
        { SUBMISSION_CLAMAV_HOST: address.address, SUBMISSION_CLAMAV_PORT: String(address.port) },
        timeoutMs,
      ),
    request: () => request,
  };
}

describe("clamd INSTREAM", () => {
  it("frames the full file and accepts a fragmented clean verdict", async () => {
    const service = await scanner((socket) => {
      socket.write("stream: ");
      socket.end("OK\0");
    });
    await expect(service.scan()).resolves.toBe("CLEAN");
    const request = service.request();
    const secondChunkHeader = commandBytes + 4 + 65_536;
    expect(request.toString("ascii", 0, commandBytes)).toBe("zINSTREAM\0");
    expect(request.readUInt32BE(commandBytes)).toBe(65_536);
    expect(request.readUInt32BE(secondChunkHeader)).toBe(4464);
    expect(request.readUInt32BE(request.length - 4)).toBe(0);
    expect(
      Buffer.concat([
        request.subarray(commandBytes + 4, secondChunkHeader),
        request.subarray(secondChunkHeader + 4, -4),
      ]),
    ).toEqual(bytes);
  });

  it("reports FOUND", async () => {
    const service = await scanner((socket) => socket.end("stream: Win.Test.EICAR_HDB-1 FOUND\0"));
    await expect(service.scan()).resolves.toBe("INFECTED");
  });

  it.each(["stream: scan failed ERROR\0", "stream: OK", cleanFrame + "extra", "x".repeat(4097)])(
    "rejects incomplete, oversized or otherwise invalid replies (case %#)",
    async (response) => {
      const service = await scanner((socket) => socket.end(response));
      await expect(service.scan()).rejects.toThrow();
    },
  );

  it("times out while awaiting a verdict after all bytes were sent", async () => {
    const service = await scanner(() => {});
    await expect(service.scan(150)).rejects.toThrow(/abort/i);
    expect(service.request().byteLength).toBe(requestBytes);
  });

  it("fails if clamd is unavailable", async () => {
    const service = await scanner(() => {});
    await stop?.();
    stop = undefined;
    await expect(service.scan()).rejects.toThrow(/ECONNREFUSED/);
  });
});
