import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { describe, expect, it } from "vitest";

import { scanRulesPdf } from "./rules-file-scanner";

const pdf = new Uint8Array(70 * 1024).fill(0x41);
pdf.set(new TextEncoder().encode("%PDF-1.7\n"));

async function withClamd(
  onSocket: (socket: Socket) => void,
  run: (env: Record<string, string>) => Promise<void>,
) {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    onSocket(socket);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("No scanner port");
    await run({
      RULES_PDF_CLAMAV_HOST: "127.0.0.1",
      RULES_PDF_CLAMAV_PORT: String(address.port),
    });
  } finally {
    for (const socket of sockets) socket.destroy();
    const closed = once(server, "close");
    server.close();
    await closed;
  }
}

function replyAfterFullStream(socket: Socket, verdict: string, observed: (wire: Buffer) => void) {
  let received = Buffer.alloc(0);
  // Command + two chunk lengths + PDF bytes + zero length terminator.
  const expectedLength = Buffer.byteLength("zINSTREAM\0") + 8 + pdf.byteLength + 4;
  socket.on("data", (chunk: Buffer) => {
    received = Buffer.concat([received, chunk]);
    if (received.byteLength < expectedLength) return;
    observed(received);
    // Split the NUL terminator into a second write to exercise reply framing.
    socket.write(verdict);
    socket.end("\0");
  });
}

describe("API-86 clamd scanner", () => {
  it("sends every byte using INSTREAM framing and accepts only a complete clean reply", async () => {
    let wire: Buffer = Buffer.alloc(0);
    await withClamd(
      (socket) =>
        replyAfterFullStream(socket, "stream: OK", (received) => {
          wire = received;
        }),
      async (env) => {
        await expect(scanRulesPdf(pdf, env)).resolves.toBe(true);
      },
    );

    const commandLength = Buffer.byteLength("zINSTREAM\0");
    expect(wire.subarray(0, commandLength).toString()).toBe("zINSTREAM\0");
    let offset = commandLength;
    const parts: Buffer[] = [];
    for (;;) {
      const length = wire.readUInt32BE(offset);
      offset += 4;
      if (length === 0) break;
      parts.push(wire.subarray(offset, offset + length));
      offset += length;
    }
    expect(parts.map((part) => part.byteLength)).toEqual([64 * 1024, 6 * 1024]);
    expect(Buffer.concat(parts)).toEqual(Buffer.from(pdf));
    expect(offset).toBe(wire.byteLength);
  });

  it("returns false on a malware detection", async () => {
    await withClamd(
      (socket) => replyAfterFullStream(socket, "stream: Test.Signature FOUND", () => {}),
      async (env) => {
        await expect(scanRulesPdf(pdf, env)).resolves.toBe(false);
      },
    );
  });

  it.each(["stream: Size limit exceeded ERROR", "unexpected OK"])(
    "rejects an error or unrecognized scanner verdict: %s",
    async (verdict) => {
      await withClamd(
        (socket) => replyAfterFullStream(socket, verdict, () => {}),
        async (env) => {
          await expect(scanRulesPdf(pdf, env)).rejects.toThrow("valid verdict");
        },
      );
    },
  );

  it("rejects an incomplete reply rather than treating it as clean", async () => {
    await withClamd(
      (socket) => {
        socket.once("data", () => socket.end("stream: OK"));
      },
      async (env) => {
        await expect(scanRulesPdf(pdf, env)).rejects.toThrow();
      },
    );
  });

  it("fails closed if the connection closes or the scanner never replies", async () => {
    await withClamd(
      (socket) => socket.destroy(),
      async (env) => {
        await expect(scanRulesPdf(pdf, env)).rejects.toThrow();
      },
    );
    await withClamd(
      (socket) => socket.on("data", () => {}),
      async (env) => {
        await expect(scanRulesPdf(pdf, env, 50)).rejects.toThrow("timed out");
      },
    );
  });

  it("rejects missing or invalid scanner configuration", async () => {
    await expect(scanRulesPdf(pdf, {})).rejects.toThrow("misconfigured");
    await expect(
      scanRulesPdf(pdf, { RULES_PDF_CLAMAV_HOST: "localhost", RULES_PDF_CLAMAV_PORT: "65536" }),
    ).rejects.toThrow("misconfigured");
  });
});
