// Raw SQL phải đọc cùng schema với câu lệnh Prisma sinh ra (PR #239): khóa dòng `FOR UPDATE` trong
// schema tạm của test tích hợp không được rơi về `public`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient } from "./client";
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

describe("createPrismaClient với ?schema= và startup options", () => {
  function schemaUrl(extra: Record<string, string> = {}): string {
    const url = new URL(process.env.DATABASE_URL!);
    url.searchParams.set("schema", db.schemaName);
    for (const [key, value] of Object.entries(extra)) url.searchParams.set(key, value);
    return url.toString();
  }

  async function readSettings(databaseUrl: string, env: Record<string, string>) {
    const client = createPrismaClient(databaseUrl, env);
    try {
      return await client.$queryRaw<{ schema: string; timeout: string }[]>`
        SELECT current_schema() AS schema, current_setting('statement_timeout') AS timeout`;
    } finally {
      await client.$disconnect();
    }
  }

  it("giữ statement_timeout trong options của URL cùng schema", async () => {
    const rows = await readSettings(schemaUrl({ options: "-c statement_timeout=2500" }), {});

    expect(rows).toEqual([{ schema: db.schemaName, timeout: "2500ms" }]);
  });

  it("giữ statement_timeout trong PGOPTIONS cùng schema", async () => {
    const rows = await readSettings(schemaUrl(), { PGOPTIONS: "-c statement_timeout=2500" });

    expect(rows).toEqual([{ schema: db.schemaName, timeout: "2500ms" }]);
  });
});
