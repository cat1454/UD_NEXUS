// Trình chạy Outbox kiểm tra lại liên kết cho E2E liên tiến trình (T-090).
// Giao tiếp NDJSON qua stdin/stdout để dùng chung một kết nối Prisma tới schema cô lập trong cả bộ test.
// Chỉ dùng cho kiểm thử (chặn chạy khi NODE_ENV=production), không nằm trong bundle production của tsdown.
import { createInterface } from "node:readline";

import {
  verifySubmissionLink,
  type DnsResolvedAddress,
  type LinkCheckTransport,
} from "@ud-nexus/core";
import { createPrismaClient } from "@ud-nexus/db";
import { assertNotProduction } from "@ud-nexus/db/testing/factories";
import { z } from "zod";

import { outboxPoll } from "../outbox/poll";
import { submissionLinkRecheckHandlers } from "../submissions/link-recheck";

assertNotProduction();

const dnsAddressSchema = z.strictObject({
  address: z.string().min(1),
  family: z.union([z.literal(4), z.literal(6)]).optional(),
});

const fakeHttpResponseSchema = z.strictObject({
  status: z.number().int().min(100).max(599),
  headers: z.record(z.string(), z.string()).default({}),
  bodyText: z.string().default(""),
  truncated: z.boolean().default(false),
});

const runRequestSchema = z.strictObject({
  nowIso: z.iso.datetime(),
  dnsByHost: z.record(z.string(), z.array(dnsAddressSchema)).default({}),
  responsesByUrl: z.record(z.string(), fakeHttpResponseSchema).default({}),
});

const DEFAULT_PUBLIC_DNS: readonly DnsResolvedAddress[] = [
  { address: "142.250.190.46", family: 4 },
];

function createDeclarativeTransport(
  dnsByHost: Readonly<Record<string, readonly DnsResolvedAddress[]>>,
  responsesByUrl: Readonly<Record<string, z.infer<typeof fakeHttpResponseSchema>>>,
): LinkCheckTransport {
  return {
    resolveDns(hostname) {
      return Promise.resolve(dnsByHost[hostname.toLowerCase()] ?? DEFAULT_PUBLIC_DNS);
    },
    request({ url }) {
      const configured = responsesByUrl[url];
      if (!configured) {
        return Promise.resolve({
          status: 404,
          headers: { "content-type": "text/html; charset=utf-8" },
          bodyText: "<html><body>Not Found</body></html>",
          truncated: false,
        });
      }
      return Promise.resolve(configured);
    },
  };
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Thiếu DATABASE_URL cho Worker outbox runner (T-090).");
  }

  const prisma = createPrismaClient(databaseUrl);
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  try {
    for await (const rawLine of rl) {
      const line = rawLine.trim();
      if (line === "") continue;
      try {
        const input = runRequestSchema.parse(JSON.parse(line));
        const nowDate = new Date(input.nowIso);
        const now = () => new Date(nowDate.getTime());
        const transport = createDeclarativeTransport(input.dnsByHost, input.responsesByUrl);
        const verifiedUrls: string[] = [];
        const handlers = submissionLinkRecheckHandlers({
          prisma,
          now,
          verifyLink: async (url) => {
            verifiedUrls.push(url);
            return verifySubmissionLink(url, transport, { now });
          },
        });
        const poll = outboxPoll(prisma, handlers, {
          logger: { info: () => {}, warn: () => {}, error: () => {} },
          clock: now,
        });
        const processedCount = await poll.run();
        process.stdout.write(`${JSON.stringify({ ok: true, processedCount, verifiedUrls })}\n`);
      } catch (error: unknown) {
        const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
        process.stdout.write(`${JSON.stringify({ ok: false, error: message })}\n`);
      }
    }
  } finally {
    rl.close();
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
