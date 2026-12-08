// Điểm vào của @ud-nexus/db: Prisma Client (sinh vào src/generated, không commit) và hàm tạo kết nối.
export { createPrismaClient, PrismaClient } from "./client";
export type { Prisma } from "./generated/prisma/client";
export type * from "./generated/prisma/models";
