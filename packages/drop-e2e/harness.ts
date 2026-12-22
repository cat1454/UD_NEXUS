import { fork, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { expect } from "vitest";
import {
  DROP_ROOM_OUTCOME_CHANNEL,
  dropRoomOutcomeMessage,
  dropJoinedKey,
  dropPresenceKey,
} from "@ud-nexus/core";
import { createIsolatedTestDatabase } from "@ud-nexus/db/testing/factories";

import { deriveCsrfToken } from "../../apps/web/lib/auth/session";
import { createDropSessionJobs, MATCH_JOB } from "../../apps/worker/src/drop/session-jobs";
import { createDropRoomOutcomeJobs } from "../../apps/worker/src/drop/room-outcome-jobs";
import { disconnectAll, startNode, stopNode } from "../../apps/realtime/src/testing/harness";

const START = Date.parse("2030-01-15T13:00:00Z");
export const at = (ms: number) => new Date(START + ms);
const port = Number(process.env["E2E_PORT"] ?? 4116);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("E2E_PORT không hợp lệ");
const origin = "http://127.0.0.1:" + port;

async function stopWeb(web: ChildProcess) {
  if (web.exitCode !== null || web.signalCode !== null) return;
  const exit = once(web, "exit");
  web.kill();
  await exit;
}

export async function startSuite() {
  const db = await createIsolatedTestDatabase("e2e_t116");
  const url = new URL(process.env.DATABASE_URL!);
  url.searchParams.set("schema", db.schemaName);
  const web = fork(new URL("../../apps/web/.next/standalone/apps/web/server.js", import.meta.url), {
    execArgv: ["--import", new URL("./web-clock.mjs", import.meta.url).href],
    env: {
      ...process.env,
      NODE_ENV: "production",
      OTP_HMAC_SECRET: randomBytes(32).toString("hex"),
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      WEB_ORIGIN: origin,
      DATABASE_URL: url.href,
    },
    stdio: ["ignore", "pipe", "inherit", "ipc"],
  });
  try {
    // Chỉ dùng server do chính lần chạy này mở thành công.
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Next chưa sẵn sàng")), 30_000);
      web.once("error", reject);
      web.once("exit", (code) => {
        clearTimeout(timeout);
        reject(new Error("Next thoát khi khởi động: " + code));
      });
      web.stdout!.on("data", (data: Buffer) => {
        if (data.toString().includes("Ready in")) {
          clearTimeout(timeout);
          resolve();
        }
      });
    });
    return { db, web };
  } catch (error) {
    await stopWeb(web);
    await db.drop();
    throw error;
  }
}

type Suite = Awaited<ReturnType<typeof startSuite>>;
export async function stopSuite({ web, db }: Suite) {
  try {
    await stopWeb(web);
  } finally {
    await db.drop();
  }
}

export async function startScenario({ db, web }: Suite) {
  let clock = at(0);
  const now = () => clock;
  async function advance(ms: number) {
    clock = at(ms);
    const reply = once(web, "message", { signal: AbortSignal.timeout(5000) });
    web.send(clock.getTime());
    const webTime: unknown = (await reply)[0];
    expect(webTime).toBe(clock.getTime());
  }
  await advance(0);
  const prisma = db.prisma;
  const node = await startNode(prisma, { now, dropSweepIntervalMs: 50, writeLog: () => {} });
  const redis = node.redis[0]!;
  const keys: string[] = [];
  const deps = { prisma: () => prisma, now, logger: { info: () => {}, error: console.error } };
  const sessions = createDropSessionJobs({
    ...deps,
    newSeed: () => 42n,
    queue: () => {
      throw new Error("Chỉ chạy trực tiếp job ghép phòng");
    },
  });
  const matchJob = sessions.jobs.find((job) => job.name === MATCH_JOB)!;
  // BullMQ dừng lượt chạy khi postpone. Test bắt đúng hạn hẹn rồi gọi lại cùng handler.
  function match(sessionId: string) {
    return matchJob.handle(
      { sessionId },
      {
        jobId: "t116",
        attemptsMade: 0,
        postpone: (runAt) => Promise.reject(Object.assign(new Error("postpone"), { runAt })),
      },
    );
  }
  const outcomes = createDropRoomOutcomeJobs({
    ...deps,
    publish: async (roomId) => {
      await redis.publish(DROP_ROOM_OUTCOME_CHANNEL, dropRoomOutcomeMessage(roomId));
    },
  });
  async function close() {
    disconnectAll();
    try {
      for (const { id } of await prisma.dropParticipant.findMany({ select: { id: true } })) {
        keys.push(dropJoinedKey(id), dropPresenceKey(id));
      }
      if (keys.length) await redis.del(...keys);
    } finally {
      try {
        await stopNode(node);
      } finally {
        await db.reset();
        await advance(0);
      }
    }
  }
  return { prisma, node, advance, match, outcomes, keys, close };
}

export async function api(
  actor: { token: string },
  path: string,
  method = "GET",
  body?: object,
  status = 200,
  errorCode?: string,
): Promise<unknown> {
  const response = await fetch(origin + "/api/v1" + path, {
    method,
    headers: {
      cookie: "ud_session=" + actor.token,
      "x-csrf-token": deriveCsrfToken(actor.token),
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  });
  const payload: unknown = response.status === 204 ? null : await response.json();
  expect(response.status, method + " " + path + " " + JSON.stringify(payload)).toBe(status);
  if (errorCode) expect(payload).toMatchObject({ errorCode });
  return payload;
}
