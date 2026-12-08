// Quy tắc nghiệp vụ dùng chung cho Web, Realtime, Worker.
// Chỉ chứa hàm thuần: không import Next.js, Prisma, Socket.IO hay BullMQ (xem 04-phuong-phap.md).
export { ConfigError, describeListenError, readOrigin, readPort } from "./env";
