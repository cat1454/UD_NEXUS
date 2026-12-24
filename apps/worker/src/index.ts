// Tiến trình Worker: hàng đợi BullMQ cho hẹn giờ công bố, hết hạn tự động và Outbox.
// Hàng đợi, hẹn giờ và quét bù khi khởi động từ T-031; Outbox thêm ở T-032.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import {
  CONNECTIONS_BRIDGE_CHANNEL,
  RESEARCH_REPORT_CLEANUP,
  SUBMISSION_FILE_CLEANUP,
  SUBMISSION_FILE_SCAN,
  DROP_ROOM_OUTCOME_CHANNEL,
  checkReadiness,
  dropRoomOutcomeMessage,
  ConfigError,
  describeListenError,
  readLogHmacKey,
  readOrigin,
  readPort,
  readRedisUrl,
  respondHealth,
  withSingleFlight,
  type ReadinessReport,
} from "@ud-nexus/core";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";
import { createSmtpMailer, readSmtpConfig, type Mailer } from "@ud-nexus/mailer";
import { createObjectStorage, type ObjectStorage } from "@ud-nexus/object-storage";
import { Redis } from "ioredis";
import { z } from "zod";

import { readDatabaseUrl } from "./config";
import {
  ACCOUNT_DELETION_SWEEP_EVERY_MS,
  ACCOUNT_DELETION_SWEEP_JOB,
  createAccountDeletionJobs,
} from "./data-requests/deletion-jobs";
import {
  DATA_EXPORT_SWEEP_EVERY_MS,
  DATA_EXPORT_SWEEP_JOB,
  createDataExportJobs,
} from "./data-requests/export-jobs";
import { SWEEP_EVERY_MS, SWEEP_JOB, createDropSessionJobs } from "./drop/session-jobs";
import {
  ROOM_RESOLVE_EVERY_MS,
  ROOM_RESOLVE_JOB,
  createDropRoomOutcomeJobs,
} from "./drop/room-outcome-jobs";
import {
  SAVED_EXPIRE_EVERY_MS,
  SAVED_EXPIRE_JOB,
  createSavedExpiryJobs,
} from "./connections/saved-expiry";
import {
  FEED_CONNECTION_SWEEP_EVERY_MS,
  FEED_CONNECTION_SWEEP_JOB,
  connectionsBridgePublisher,
  createFeedConnectionJobs,
  createRedisNoticeMarkers,
} from "./feed/connection-jobs";
import {
  MENTOR_REMINDER_EVERY_MS,
  MENTOR_REMINDER_JOB,
  createMentorReminderJobs,
} from "./mentoring/reminder-jobs";
import {
  createUnitReviewJobs,
  UNIT_REVIEW_SWEEP_EVERY_MS,
  UNIT_REVIEW_SWEEP_JOB,
} from "./organizer-units/review-jobs";
import { createJobRegistry, defineJob, type JobDefinition } from "./job-registry";
import { createJobRuntime, type JobRuntime } from "./job-runtime";
import { notifyHandlers } from "./notifications/notify";
import { createWebPushSender, readVapidConfig } from "./notifications/web-push";
import { createOrganizerInvitationConsumer } from "./outbox/send-organizer-invitation";
import {
  OUTBOX_ALERT_EVERY_MS,
  OUTBOX_ALERT_JOB,
  createOutboxFailedAlert,
  readOpsAlertUrl,
} from "./outbox/failed-alert";
import { outboxPoll } from "./outbox/poll";
import { createResearchReportCleanup } from "./outbox/research-report";
import { createSubmissionFileCleanup } from "./outbox/submission-file";
import {
  createSubmissionFileScan,
  enqueuePendingSubmissionFileScans,
} from "./outbox/submission-file-scan";
import { createCertificateJobs } from "./results/certificate-jobs";
import {
  PUBLISH_SWEEP_EVERY_MS,
  PUBLISH_SWEEP_JOB,
  createPublishResultsJobs,
} from "./results/publish-jobs";
import { consoleLogger, setLogRefKey } from "./logger";
import { RETENTION_CRON, RETENTION_JOB, createRetentionJobs } from "./retention/purge-jobs";
import { scheduleDaily, schedulePolling } from "./schedule";
import { runStartupSweeps, type StartupSweep } from "./startup-sweep";
import { submissionLinkRecheckHandlers } from "./submissions/link-recheck";

const DEFAULT_HEALTH_PORT = 4002;
// Mặc định chỉ nghe trên máy cục bộ; Docker Compose (T-009) đặt BIND_HOST=0.0.0.0.
const DEFAULT_BIND_HOST = "127.0.0.1";
// Quá thời hạn này mà chưa đóng xong thì thoát cưỡng bức (Docker gửi SIGKILL sau 10 giây).
const SHUTDOWN_TIMEOUT_MS = 8_000;
const OUTBOX_POLL_EVERY_MS = 5_000;
const DEV_WEB_ORIGIN = "http://localhost:3000";

/** Cổng nội bộ cho Docker/giám sát: `/health/live` (API-130) và `/health/ready` (API-131). */
function createHealthHandler(
  readiness: () => Promise<ReadinessReport>,
): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    respondHealth(req.method, req.url, readiness).then(
      (health) => {
        const status = health?.status ?? 404;
        const body = health?.body ?? { statusCode: 404 };
        res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
      },
      (error: unknown) => {
        consoleLogger.error("[worker] Lỗi khi trả health check", error);
        res.writeHead(500, { "Content-Type": "application/json" }).end('{"statusCode":500}');
      },
    );
  };
}

/**
 * Sẵn sàng khi CSDL (job Phiên ghép đội, T-068) và Redis trả lời, Worker BullMQ còn nhận job;
 * đang dừng thì báo chưa sẵn sàng (API-131).
 */
function createReadiness(runtime: JobRuntime, prisma: PrismaClient, isShuttingDown: () => boolean) {
  // Tạo một lần: mỗi phụ thuộc chỉ một truy vấn đang chờ, CSDL treo không làm cạn pool.
  const checks = {
    db: withSingleFlight(() => prisma.$queryRaw`SELECT 1`),
    // Đếm job là một lượt đi về Redis; BullMQ 6 không mở lệnh PING qua lớp backend.
    redis: withSingleFlight(() => runtime.queue.count()),
    queue: () =>
      runtime.worker.isRunning()
        ? Promise.resolve()
        : Promise.reject(new Error("Worker BullMQ không chạy")),
  };
  return () => checkReadiness(checks, { isShuttingDown: isShuttingDown() });
}

function main(): void {
  const port = readPort(process.env, "WORKER_HEALTH_PORT", DEFAULT_HEALTH_PORT);
  const host = process.env.BIND_HOST?.trim() || DEFAULT_BIND_HOST;
  const redisUrl = readRedisUrl(process.env);
  // Thiếu khóa thì log bỏ ID tham chiếu (không dừng tiến trình); khóa quá ngắn là lỗi cấu hình.
  const logHmacKey = readLogHmacKey(process.env);
  if (logHmacKey === undefined && process.env.NODE_ENV === "production") {
    consoleLogger.warn("LOG_HMAC_KEY chưa đặt: log không ghi ID tham chiếu.");
  }
  setLogRefKey(logHmacKey);
  const prisma = createPrismaClient(readDatabaseUrl(process.env));
  // Thiếu SMTP_HOST hay MAIL_FROM thì dừng ngay lúc khởi động, không đợi tới lúc gửi thư đầu tiên.
  const mailer = createSmtpMailer(readSmtpConfig(process.env));
  const vapid = readVapidConfig(process.env);
  if (vapid === undefined) {
    consoleLogger.info("[worker] Chưa đặt VAPID_*: tắt Web Push, thông báo gửi qua email.");
  }

  // Hàng đợi chỉ có sau khi tạo runtime, nên job cần hàng đợi lấy qua hàm.
  const holder: { runtime?: JobRuntime } = {};
  const queue = () => {
    if (holder.runtime === undefined) throw new Error("Hàng đợi chưa sẵn sàng");
    return holder.runtime.queue;
  };
  const drop = createDropSessionJobs({ prisma: () => prisma, queue, logger: consoleLogger });
  const publishResults = createPublishResultsJobs({
    prisma: () => prisma,
    queue,
    logger: consoleLogger,
  });
  // Kênh phát cho Realtime (T-098); kết nối riêng để Pub/Sub không tranh với hàng đợi.
  const publisher = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
  publisher.on("error", () => consoleLogger.error("[worker] Lỗi kết nối Redis publisher"));
  const roomOutcomes = createDropRoomOutcomeJobs({
    prisma: () => prisma,
    logger: consoleLogger,
    publish: async (roomId) => {
      await publisher.publish(DROP_ROOM_OUTCOME_CHANNEL, dropRoomOutcomeMessage(roomId));
    },
  });
  const savedExpiry = createSavedExpiryJobs({
    prisma: () => prisma,
    logger: consoleLogger,
    publish: async (message) => {
      await publisher.publish(CONNECTIONS_BRIDGE_CHANNEL, message);
    },
  });
  // Task nghiệp vụ thêm job và quét bù của mình vào hai danh sách này (T-065, T-086).
  const feed = createFeedConnectionJobs({
    prisma: () => prisma,
    publish: connectionsBridgePublisher(publisher),
    markers: createRedisNoticeMarkers(publisher),
    logger: consoleLogger,
  });
  const mentorReminders = createMentorReminderJobs({
    prisma: () => prisma,
    logger: consoleLogger,
  });
  const unitReviews = createUnitReviewJobs({ prisma: () => prisma, logger: consoleLogger });
  const retention = createRetentionJobs({ prisma: () => prisma, logger: consoleLogger });
  // Task nghiệp vụ đăng ký hàm xử lý theo loại sự kiện Outbox vào Map dưới đây. NOTIFY (T-044) phục vụ
  // mọi thông báo; chỗ phát chỉ cần `buildNotifyEvent` của @ud-nexus/core.
  let objectStorage: ObjectStorage | undefined;
  const storage = () => (objectStorage ??= createObjectStorage());
  const dataExports = createDataExportJobs({
    prisma: () => prisma,
    storage,
    logger: consoleLogger,
  });
  const certificates = createCertificateJobs({ prisma: () => prisma, storage });
  const accountDeletions = createAccountDeletionJobs({
    prisma: () => prisma,
    logger: consoleLogger,
  });
  const outboxHandlers = new Map([
    ...accountDeletions.outboxHandlers,
    ...dataExports.outboxHandlers,
    ...certificates.outboxHandlers,
    [SUBMISSION_FILE_CLEANUP, createSubmissionFileCleanup(prisma, storage)],
    [RESEARCH_REPORT_CLEANUP, createResearchReportCleanup(prisma, storage)],
    ...feed.outboxHandlers,
    ...submissionLinkRecheckHandlers({ prisma }),
    ...notifyHandlers({
      prisma,
      mailer,
      push: vapid === undefined ? undefined : createWebPushSender(vapid),
      webOrigin: readOrigin(process.env, "WEB_ORIGIN", DEV_WEB_ORIGIN),
      logger: consoleLogger,
    }),
  ]);
  outboxHandlers.set(
    "SEND_ORGANIZER_INVITATION",
    createOrganizerInvitationConsumer({
      prisma,
      mailer,
      webOrigin: readOrigin(process.env, "WEB_ORIGIN", DEV_WEB_ORIGIN),
    }),
  );
  outboxHandlers.set(
    "SEND_JUDGE_INVITATION",
    createOrganizerInvitationConsumer({
      prisma,
      mailer,
      webOrigin: readOrigin(process.env, "WEB_ORIGIN", DEV_WEB_ORIGIN),
    }),
  );
  outboxHandlers.set(
    "SEND_MENTOR_INVITATION",
    createOrganizerInvitationConsumer({
      prisma,
      mailer,
      webOrigin: readOrigin(process.env, "WEB_ORIGIN", DEV_WEB_ORIGIN),
    }),
  );
  outboxHandlers.set(
    "SEND_COMPETITION_STAFF_INVITATION",
    createOrganizerInvitationConsumer({
      prisma,
      mailer,
      webOrigin: readOrigin(process.env, "WEB_ORIGIN", DEV_WEB_ORIGIN),
    }),
  );
  const outbox = outboxPoll(prisma, outboxHandlers, { logger: consoleLogger });
  const fileScans = outboxPoll(
    prisma,
    new Map([[SUBMISSION_FILE_SCAN, createSubmissionFileScan(prisma, storage)]]),
    { logger: consoleLogger, batchSize: 4 },
  );
  const failedAlert = createOutboxFailedAlert({
    prisma: () => prisma,
    markers: publisher,
    alertUrl: readOpsAlertUrl(process.env),
    environment: readOrigin(process.env, "WEB_ORIGIN", DEV_WEB_ORIGIN),
    logger: consoleLogger,
  });
  let scanPollRunning = false;
  const scanPoll = defineJob({
    name: "submission-file-scan-poll",
    schema: z.strictObject({}),
    async handle() {
      // Leave a Worker slot for other jobs even when object storage is slow.
      if (scanPollRunning) return;
      scanPollRunning = true;
      try {
        await fileScans.run();
      } finally {
        scanPollRunning = false;
      }
    },
  });
  const jobs: readonly JobDefinition<unknown>[] = [
    ...drop.jobs,
    ...publishResults.jobs,
    ...roomOutcomes.jobs,
    ...savedExpiry.jobs,
    ...feed.jobs,
    ...mentorReminders.jobs,
    ...unitReviews.jobs,
    ...dataExports.jobs,
    ...accountDeletions.jobs,
    ...retention.jobs,
    outbox.job,
    failedAlert.job,
    scanPoll,
  ];
  const startupSweeps: readonly StartupSweep[] = [
    publishResults.startupSweep,
    drop.startupSweep,
    {
      name: FEED_CONNECTION_SWEEP_JOB,
      run: async () => {
        const report = await feed.sweep();
        return (
          report.requestsExpired +
          report.channelsExpired +
          report.channelsClosed +
          report.expiredNotices +
          report.reminders
        );
      },
    },
    { name: scanPoll.name, run: () => enqueuePendingSubmissionFileScans(prisma) },
    certificates.startupSweep,
    { name: outbox.job.name, run: outbox.run },
    // Để cuối: Worker tắt đúng giờ dọn thì dọn bù lúc khởi động, không làm chậm các quét bù khác.
    { name: RETENTION_JOB, run: retention.purge },
  ];

  const runtime = createJobRuntime({
    redisUrl,
    registry: createJobRegistry(jobs),
    logger: consoleLogger,
  });
  holder.runtime = runtime;
  // Không bao giờ ném: quét bù lỗi chỉ ghi log để Worker vẫn chạy các job đã có trong Redis.
  void runStartupSweeps(startupSweeps, { queue: runtime.queue }, consoleLogger);
  schedulePolling(runtime.queue, outbox.job.name, OUTBOX_POLL_EVERY_MS).catch((error: unknown) =>
    consoleLogger.error("[worker] Không đặt được lịch quét Outbox", error),
  );
  schedulePolling(runtime.queue, OUTBOX_ALERT_JOB, OUTBOX_ALERT_EVERY_MS).catch((error: unknown) =>
    consoleLogger.error("[worker] Không đặt được lịch cảnh báo Outbox", error),
  );
  schedulePolling(runtime.queue, scanPoll.name, OUTBOX_POLL_EVERY_MS).catch((error: unknown) =>
    consoleLogger.error("[worker] Không đặt được lịch quét tệp dự thi", error),
  );
  schedulePolling(runtime.queue, PUBLISH_SWEEP_JOB, PUBLISH_SWEEP_EVERY_MS).catch(
    (error: unknown) =>
      consoleLogger.error("[worker] Không đặt được lịch quét công bố kết quả", error),
  );

  schedulePolling(runtime.queue, ROOM_RESOLVE_JOB, ROOM_RESOLVE_EVERY_MS).catch((error: unknown) =>
    consoleLogger.error("[worker] Không đặt được lịch chốt kết quả phòng", error),
  );
  schedulePolling(runtime.queue, SAVED_EXPIRE_JOB, SAVED_EXPIRE_EVERY_MS).catch((error: unknown) =>
    consoleLogger.error("[worker] Không đặt được lịch đóng kênh kết nối hết hạn", error),
  );
  // Phiên mới tạo khi Worker đang chạy được hẹn ở lượt quét kế tiếp (tối đa 1 phút).
  schedulePolling(runtime.queue, SWEEP_JOB, SWEEP_EVERY_MS).catch((error: unknown) =>
    consoleLogger.error("[worker] Không đặt được lịch quét phiên", error),
  );

  schedulePolling(runtime.queue, FEED_CONNECTION_SWEEP_JOB, FEED_CONNECTION_SWEEP_EVERY_MS).catch(
    (error: unknown) =>
      consoleLogger.error("[worker] Không đặt được lịch quét kênh Bảng tin", error),
  );

  schedulePolling(runtime.queue, MENTOR_REMINDER_JOB, MENTOR_REMINDER_EVERY_MS).catch(
    (error: unknown) => consoleLogger.error("[worker] Không đặt được lịch nhắc buổi cố vấn", error),
  );
  schedulePolling(runtime.queue, UNIT_REVIEW_SWEEP_JOB, UNIT_REVIEW_SWEEP_EVERY_MS).catch(
    (error: unknown) =>
      consoleLogger.error("[worker] Không đặt được lịch quét hạn duyệt đơn vị", error),
  );
  schedulePolling(runtime.queue, ACCOUNT_DELETION_SWEEP_JOB, ACCOUNT_DELETION_SWEEP_EVERY_MS).catch(
    (error: unknown) =>
      consoleLogger.error("[worker] Không đặt được lịch quét xóa tài khoản", error),
  );
  schedulePolling(runtime.queue, DATA_EXPORT_SWEEP_JOB, DATA_EXPORT_SWEEP_EVERY_MS).catch(
    (error: unknown) =>
      consoleLogger.error("[worker] Không đặt được lịch dọn tệp xuất dữ liệu", error),
  );
  scheduleDaily(runtime.queue, RETENTION_JOB, RETENTION_CRON).catch((error: unknown) =>
    consoleLogger.error("[worker] Không đặt được lịch dọn dữ liệu hằng đêm", error),
  );

  let isShuttingDown = false;
  const healthServer = createServer(
    createHealthHandler(createReadiness(runtime, prisma, () => isShuttingDown)),
  );
  // Lỗi mở cổng xảy ra bất đồng bộ nên không đi qua try/catch quanh main().
  healthServer.once("error", (error: NodeJS.ErrnoException) => {
    fail(describeListenError(error, "WORKER_HEALTH_PORT", port) ?? error);
  });
  healthServer.listen(port, host, () => {
    consoleLogger.info(`[worker] Đang chạy, health check tại http://${host}:${port}/health/ready`);
  });

  const shutdown = (signal: NodeJS.Signals): void => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    consoleLogger.info(`[worker] Nhận ${signal}, dừng tiến trình...`);
    setTimeout(() => {
      consoleLogger.error("[worker] Đóng quá thời hạn, thoát cưỡng bức");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();
    void closeAll(runtime, prisma, mailer, healthServer, publisher).then((isClean) =>
      process.exit(isClean ? 0 : 1),
    );
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

/**
 * Đóng hàng đợi trước (Worker chờ job đang chạy xong), rồi mới đóng health server. Job chạy quá
 * SHUTDOWN_TIMEOUT_MS bị cắt khi thoát cưỡng bức; BullMQ coi là job treo (stalled) và chạy lại sau
 * khoảng lockDuration (30 giây). Job bị cắt quá maxStalledCount (mặc định 1) lần thì chuyển thất bại
 * mà không qua thử lại, nên handler nặng cần chia nhỏ hoặc chạy dưới 8 giây.
 */
async function closeAll(
  runtime: JobRuntime,
  prisma: PrismaClient,
  mailer: Mailer,
  healthServer: Server,
  publisher: Redis,
): Promise<boolean> {
  let isClean = true;
  try {
    await runtime.close();
  } catch (error) {
    isClean = false;
    consoleLogger.error("[worker] Lỗi khi đóng hàng đợi BullMQ", error);
  } finally {
    // Các job đang chạy vẫn cần phát kết quả trước khi đóng kết nối Redis.
    publisher.disconnect();
  }
  try {
    await mailer.close();
  } catch (error) {
    isClean = false;
    consoleLogger.error("[worker] Lỗi khi đóng kết nối SMTP", error);
  }
  try {
    await prisma.$disconnect();
  } catch (error) {
    isClean = false;
    consoleLogger.error("[worker] Lỗi khi đóng kết nối CSDL", error);
  }
  await new Promise<void>((resolve) => {
    healthServer.close((error) => {
      // Tín hiệu dừng đến trước khi server kịp mở cổng thì không có gì để đóng.
      if (error && (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING") {
        isClean = false;
        consoleLogger.error("[worker] Lỗi khi đóng health server", error);
      }
      resolve();
    });
    healthServer.closeAllConnections();
  });
  return isClean;
}

process.on("unhandledRejection", (reason) => {
  consoleLogger.error("[worker] Promise bị từ chối mà không được xử lý", reason);
  process.exit(1);
});

/** Dừng tiến trình với thông báo rõ ràng; ConfigError in kèm cách khắc phục. */
function fail(error: unknown): never {
  if (error instanceof ConfigError) {
    consoleLogger.error(`[worker] ${error.message}\nCách khắc phục: ${error.hint}`);
  } else {
    consoleLogger.error("[worker] Không khởi động được", error);
  }
  process.exit(1);
}

try {
  main();
} catch (error) {
  fail(error);
}
