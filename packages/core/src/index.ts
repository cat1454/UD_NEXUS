// Quy tắc nghiệp vụ dùng chung cho Web, Realtime, Worker.
// Chỉ chứa hàm thuần: không import Next.js, Prisma, Socket.IO hay BullMQ (xem 04-phuong-phap.md).
// Tệp này chỉ gộp cửa vào của từng nhóm. Hàm mới xuất ở `src/<nhóm>/index.ts`.
export { ConfigError, describeListenError, readOrigin, readPort, readRedisUrl } from "./env";
export {
  HEALTH_CHECK_TIMEOUT_MS,
  HEALTH_LIVE_PATH,
  HEALTH_READY_PATH,
  checkReadiness,
  respondHealth,
  withSingleFlight,
  type HealthCheck,
  type HealthCheckStatus,
  type HealthHttpResponse,
  type ReadinessOptions,
  type ReadinessReport,
} from "./health";
export * from "./admin";
export * from "./api";
export * from "./auth";
export * from "./competition";
export * from "./connections";
export * from "./data-requests";
export * from "./drop";
export * from "./feed";
export * from "./judging";
export * from "./mentoring";
export * from "./moderation";
export * from "./notifications";
export * from "./organizer";
export * from "./research";
export * from "./submission";
export * from "./team";
