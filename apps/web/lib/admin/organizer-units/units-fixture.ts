// Dữ liệu và cách gọi API dùng chung cho test tích hợp của đơn vị tổ chức (T-543).
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import type { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

export interface TestActor {
  readonly id: string;
  readonly email: string;
  readonly headers: Readonly<Record<string, string>>;
}

export async function createActor(
  prisma: PrismaClient,
  now: Date,
  user: { readonly systemRole?: string; readonly email?: string } = {},
): Promise<TestActor> {
  const row = await createTestFactories(prisma).user({ systemRole: "STUDENT", ...user });
  const { token } = await createSession(prisma, {
    userId: row.id,
    systemRole: row.systemRole,
    userAgent: "vitest",
    now,
  });
  await prisma.consentRecord.create({
    data: {
      userId: row.id,
      purpose: "CORE_PROCESSING",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    },
  });
  return {
    id: row.id,
    email: row.email,
    headers: {
      cookie: `${SESSION_COOKIE}=${token}`,
      [CSRF_HEADER]: deriveCsrfToken(token),
      "content-type": "application/json",
    },
  };
}

export interface TestCall {
  readonly actor: TestActor;
  readonly method?: string;
  readonly params?: Readonly<Record<string, string>>;
  readonly query?: string;
  readonly body?: unknown;
}

export async function callRoute(route: ReturnType<typeof apiRoute>, call: TestCall) {
  const response = await route(
    new Request(`http://localhost/api/v1/test${call.query ?? ""}`, {
      method: call.method ?? "POST",
      headers: call.actor.headers,
      body: call.body === undefined ? undefined : JSON.stringify(call.body),
    }),
    { params: Promise.resolve(call.params ?? {}) },
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

export interface TestUnitInput {
  readonly unitType: string;
  readonly universityId?: string | null;
  readonly parentId?: string | null;
  readonly status?: string;
  readonly leadId?: string;
  readonly submittedAt?: Date;
}

let unitSequence = 0;

export function createTestUnit(prisma: PrismaClient, input: TestUnitInput) {
  const { leadId, universityId = null, parentId = null, status = "APPROVED", ...rest } = input;
  unitSequence += 1;
  return prisma.organizerUnit.create({
    data: {
      ...rest,
      name: `${input.unitType} ${unitSequence}`,
      universityId,
      parentId,
      status,
      contactUserId: leadId ?? null,
      contactName: "Đại diện",
      contactEmail: `unit-${unitSequence}@example.test`,
      evidenceUrl: "https://example.test/proof",
      ...(leadId === undefined ? {} : { members: { create: { userId: leadId, role: "LEAD" } } }),
    },
  });
}
