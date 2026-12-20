import { createConnection, type Socket } from "node:net";
import { addAbortSignal, Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { readPort } from "@ud-nexus/core";

const MAX_REPLY_BYTES = 4096;
const CHUNK_BYTES = 64 * 1024;
const TIMEOUT_MS = 30_000;

type ScanVerdict = "CLEAN" | "INFECTED";
export type ScanFile = (chunks: AsyncIterable<Uint8Array>) => Promise<ScanVerdict>;

export async function scanWithClamAv(
  chunks: AsyncIterable<Uint8Array>,
  env: Readonly<Record<string, string | undefined>> = process.env,
  timeoutMs = TIMEOUT_MS,
): Promise<ScanVerdict> {
  const host = env.SUBMISSION_CLAMAV_HOST?.trim();
  if (!host) throw new Error("Thiếu SUBMISSION_CLAMAV_HOST.");
  const port = readPort(env, "SUBMISSION_CLAMAV_PORT", 3310);
  const signal = AbortSignal.timeout(timeoutMs);
  const socket = addAbortSignal(signal, createConnection({ host, port }));

  try {
    const [verdict] = await Promise.all([
      readVerdict(socket),
      pipeline(Readable.from(frames(chunks), { objectMode: false }), socket, {
        end: false,
        signal,
      }),
    ]);
    // The stream may finish sending before clamd finishes processing the file.
    signal.throwIfAborted();
    return verdict;
  } finally {
    socket.destroy();
  }
}

async function* frames(chunks: AsyncIterable<Uint8Array>) {
  yield Buffer.from("zINSTREAM\0");
  for await (const bytes of chunks) {
    for (let offset = 0; offset < bytes.byteLength; offset += CHUNK_BYTES) {
      const chunk = bytes.subarray(offset, offset + CHUNK_BYTES);
      const size = Buffer.alloc(4);
      size.writeUInt32BE(chunk.byteLength);
      yield size;
      yield chunk;
    }
  }
  yield Buffer.alloc(4);
}

function readVerdict(socket: Socket): Promise<ScanVerdict> {
  return new Promise((resolve, reject) => {
    let reply = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      if (reply.byteLength + chunk.byteLength > MAX_REPLY_BYTES) {
        reject(new Error("Phản hồi ClamAV vượt giới hạn."));
        return;
      }
      reply = Buffer.concat([reply, chunk]);
      const terminator = reply.indexOf(0);
      if (terminator === -1) return;
      const verdict = reply.subarray(0, terminator).toString("utf8");
      if (terminator === reply.byteLength - 1 && verdict === "stream: OK") {
        resolve("CLEAN");
      } else if (terminator === reply.byteLength - 1 && /^stream: [^\r\n]+ FOUND$/.test(verdict)) {
        resolve("INFECTED");
      } else {
        reject(new Error("ClamAV không trả kết quả quét hợp lệ."));
      }
    });
    socket.once("error", reject);
    socket.once("close", () => reject(new Error("ClamAV đóng kết nối trước kết quả quét.")));
  });
}
