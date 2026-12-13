// Raw SQL phải đọc cùng schema với câu lệnh Prisma sinh ra (PR #239): khóa dòng `FOR UPDATE` trong
// schema tạm của test tích hợp không được rơi về `public`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createIsolatedTestDatabase, type IsolatedTestDatabase } from "./testing/database";

let db: IsolatedTestDatabase;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_client");
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

describe("createPrismaClient với ?schema=", () => {
  it("raw SQL chạy trong schema của URL", async () => {
    const rows = await db.prisma.$queryRaw<{ schema: string }[]>`SELECT current_schema() AS schema`;

    expect(rows).toEqual([{ schema: db.schemaName }]);
  });

  it("raw SQL khóa được đúng dòng mà Prisma vừa ghi", async () => {
    const university = await db.prisma.university.create({
      data: { code: "UDN-IT", name: "Trường test search_path" },
    });

    const locked = await db.prisma.$transaction(
      (tx) =>
        tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM universities WHERE id = ${university.id}::uuid FOR UPDATE`,
    );

    expect(locked).toEqual([{ id: university.id }]);
  });
});
