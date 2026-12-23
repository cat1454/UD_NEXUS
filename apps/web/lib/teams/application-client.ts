// Gọi API đơn vào đội từ trình duyệt (U06, T-426): API-188 đến API-192.
import type { z } from "zod";

import { requestJson } from "./api-client";
import type {
  myApplicationListSchema,
  receivedApplicationListSchema,
  teamApplicationSchema,
} from "./application-endpoints";

export type TeamApplication = z.output<typeof teamApplicationSchema>;
export type MyApplicationPage = z.output<typeof myApplicationListSchema>;
export type MyApplication = MyApplicationPage["data"][number];
export type TeamApplicationPage = z.output<typeof receivedApplicationListSchema>;
export type ReceivedApplication = TeamApplicationPage["data"][number];
export type ApplicationDecision = "ACCEPT" | "REJECT";

export function submitTeamApplication(
  recruitmentId: string,
  message: string,
): Promise<TeamApplication> {
  const text = message.trim();
  return requestJson(`/api/v1/team-recruitments/${recruitmentId}/applications`, {
    method: "POST",
    body: text === "" ? {} : { message: text },
  });
}

export function listMyApplications(
  page: number,
  size: number,
  signal?: AbortSignal,
): Promise<MyApplicationPage> {
  return requestJson(`/api/v1/me/team-applications?page=${page}&size=${size}`, { signal });
}

export function listReceivedApplications(
  teamId: string,
  page: number,
  size: number,
  signal?: AbortSignal,
): Promise<TeamApplicationPage> {
  const query = `status=PENDING&page=${page}&size=${size}`;
  return requestJson(`/api/v1/teams/${teamId}/applications?${query}`, { signal });
}

export function withdrawTeamApplication(applicationId: string): Promise<TeamApplication> {
  return requestJson(`/api/v1/team-applications/${applicationId}/withdraw`, { method: "POST" });
}

export function decideTeamApplication(
  applicationId: string,
  decision: ApplicationDecision,
): Promise<TeamApplication> {
  return requestJson(`/api/v1/team-applications/${applicationId}/decision`, {
    method: "POST",
    body: { decision },
  });
}
