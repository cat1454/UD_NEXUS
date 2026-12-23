// Báo nhóm vận hành khi có sự kiện Outbox rơi vào FAILED (T-114). Gửi thẳng tới webhook, không đi qua
// Outbox hay email vì chính hai đường đó có thể đang hỏng.
import type { PrismaClient } from "@ud-nexus/db";
import { ConfigError } from "@ud-nexus/core";
import { z } from "zod";

import { defineJob, type JobDefinition } from "../job-registry";
import type { Logger } from "../logger";

export const OUTBOX_ALERT_JOB = "outbox-failed-alert";
export const OUTBOX_ALERT_EVERY_MS = 5 * 60_000;
const ALERT_TIMEOUT_MS = 15_000;
/** Số sự kiện mới nhất được xét mỗi lượt; nhiều hơn thì một thông báo đã đủ để vào kiểm tra. */
const SCAN_LIMIT = 500;
/** Sự kiện còn hỏng sau chừng này được nhắc lại một lần. */
const REMIND_AFTER_SECONDS = 24 * 60 * 60;
const MARKER_PREFIX = "ops:outbox-failed:";

export interface AlertMarkers {
  set(key: string, value: string, mode: "EX", ttl: number, flag: "NX"): Promise<string | null>;
  del(...keys: string[]): Promise<number>;
}

export interface OutboxFailedAlertDeps {
  readonly prisma: () => PrismaClient;
  readonly markers: AlertMarkers;
  /** Bỏ trống thì không gửi; log lỗi của từng sự kiện vẫn có ở `outboxPoll`. */
  readonly alertUrl: string | undefined;
  readonly environment: string;
  readonly logger: Logger;
  readonly fetch?: typeof fetch;
}

/** Địa chỉ webhook là bí mật: không đưa giá trị vào thông báo lỗi. */
export function readOpsAlertUrl(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const raw = env.OPS_ALERT_URL?.trim();
  if (raw === undefined || raw === "") return undefined;
  if (!URL.canParse(raw) || new URL(raw).protocol !== "https:") {
    throw new ConfigError(
      "OPS_ALERT_URL không hợp lệ.",
      "Dán địa chỉ https:// của webhook Discord, Slack hoặc Google Chat, hoặc bỏ trống.",
    );
  }
  return raw;
}

export function createOutboxFailedAlert(deps: OutboxFailedAlertDeps): {
  readonly job: JobDefinition<unknown>;
  /** Trả số sự kiện vừa được báo. */
  run(): Promise<number>;
} {
  async function run(): Promise<number> {
    if (deps.alertUrl === undefined) return 0;
    const failed = await deps.prisma().outboxEvent.findMany({
      where: { status: "FAILED" },
      orderBy: { createdAt: "desc" },
      take: SCAN_LIMIT,
      select: { id: true, eventType: true },
    });
    const fresh: { id: string; eventType: string }[] = [];
    for (const event of failed) {
      const claimed = await deps.markers.set(
        MARKER_PREFIX + event.id,
        "1",
        "EX",
        REMIND_AFTER_SECONDS,
        "NX",
      );
      if (claimed === "OK") fresh.push(event);
    }
    if (fresh.length === 0) return 0;
    try {
      await post(deps, deps.alertUrl, describe(deps.environment, fresh));
    } catch (error) {
      // Nhả dấu để lượt sau báo lại.
      await deps.markers.del(...fresh.map((event) => MARKER_PREFIX + event.id));
      throw error;
    }
    deps.logger.info(`[worker] Đã báo ${fresh.length} sự kiện Outbox FAILED`);
    return fresh.length;
  }

  return {
    run,
    job: defineJob({
      name: OUTBOX_ALERT_JOB,
      schema: z.strictObject({}),
      async handle() {
        await run();
      },
    }),
  };
}

/** Chỉ nêu số lượng và loại sự kiện, không gửi payload hay mã đối tượng ra dịch vụ ngoài. */
function describe(environment: string, events: readonly { eventType: string }[]): string {
  const counts = new Map<string, number>();
  for (const { eventType } of events) counts.set(eventType, (counts.get(eventType) ?? 0) + 1);
  const types = [...counts].map(([type, count]) => `${type} ${count}`).join(", ");
  return `UD_NEXUS (${environment}): ${events.length} sự kiện Outbox chuyển sang FAILED: ${types}. Xem runbook "Sự kiện Outbox FAILED".`;
}

async function post(deps: OutboxFailedAlertDeps, url: string, message: string): Promise<void> {
  // "text" cho Slack và Google Chat, "content" cho Discord.
  const response = await (deps.fetch ?? fetch)(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: message, content: message }),
    signal: AbortSignal.timeout(ALERT_TIMEOUT_MS),
  }).catch(() => {
    // Lỗi gốc của fetch có thể chứa địa chỉ webhook.
    throw new Error("Không gọi được webhook cảnh báo");
  });
  if (!response.ok) throw new Error(`Webhook cảnh báo trả mã ${response.status}`);
}
