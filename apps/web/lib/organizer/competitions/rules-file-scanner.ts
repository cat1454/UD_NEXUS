import { createConnection } from "node:net";

const DEFAULT_PORT = 3310;
const SCAN_TIMEOUT_MS = 30_000;
const CHUNK_BYTES = 64 * 1024;
const MAX_REPLY_BYTES = 4096;
const COMMAND = Buffer.from("zINSTREAM\0");

/**
 * Scan the already size-limited PDF using clamd's INSTREAM protocol.
 * Only an explicit, complete CLEAN reply permits storage; errors are not clean.
 * clamd TCP must be on a trusted private network (it has no authentication or TLS).
 */
export async function scanRulesPdf(
  bytes: Uint8Array,
  env: Readonly<Record<string, string | undefined>> = process.env,
  timeoutMs = SCAN_TIMEOUT_MS,
): Promise<boolean> {
  const host = env.RULES_PDF_CLAMAV_HOST?.trim();
  const rawPort = env.RULES_PDF_CLAMAV_PORT?.trim();
  const port = rawPort ? Number(rawPort) : DEFAULT_PORT;
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Rules PDF malware scanner is missing or misconfigured");
  }

  // Each chunk is prefixed with its unsigned big-endian size, ending with a zero-size chunk.
  const frames: Buffer[] = [COMMAND];
  for (let offset = 0; offset < bytes.byteLength; offset += CHUNK_BYTES) {
    const chunk = bytes.subarray(offset, offset + CHUNK_BYTES);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(chunk.byteLength);
    frames.push(size, Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
  }
  frames.push(Buffer.alloc(4));

  return new Promise<boolean>((resolve, reject) => {
    const socket = createConnection({ host, port });
    let reply = Buffer.alloc(0);
    let sent = false;
    let settled = false;
    let result: boolean | undefined;
    const timer = setTimeout(() => fail("Rules PDF scanner timed out"), timeoutMs);

    function finish() {
      if (settled || !sent || result === undefined) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    }

    function fail(message: string) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      reject(new Error(message));
    }

    socket.once("connect", () => {
      socket.write(Buffer.concat(frames), (error) => {
        if (error) {
          fail("Could not send PDF to scanner");
          return;
        }
        sent = true;
        finish();
      });
    });
    socket.on("data", (chunk: Buffer) => {
      if (reply.byteLength + chunk.byteLength > MAX_REPLY_BYTES) {
        fail("Invalid rules PDF scanner reply");
        return;
      }
      reply = Buffer.concat([reply, chunk]);
      const terminator = reply.indexOf(0);
      if (terminator === -1) return;
      if (terminator !== reply.byteLength - 1) {
        fail("Invalid rules PDF scanner reply");
        return;
      }
      const verdict = reply.subarray(0, terminator).toString("utf8");
      if (verdict === "stream: OK") {
        result = true;
      } else if (/^stream: [^\r\n]+ FOUND$/.test(verdict)) {
        result = false;
      } else {
        fail("Rules PDF scanner did not return a valid verdict");
        return;
      }
      finish();
    });
    socket.once("error", () => fail("Rules PDF scanner connection failed"));
    socket.once("close", () => fail("Rules PDF scanner closed before a complete verdict"));
  });
}
