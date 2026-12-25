// Gọi API đề tài gợi ý từ trình duyệt (SC-52, SC-53, ADR-58).
import { requestJson } from "@/lib/teams/api-client";

import { withQuery, type ResearchPage } from "./api-client";
import type {
  ResearchTopicApplicationItem,
  ResearchTopicItem,
  ResearchTopicScope,
} from "./topics-endpoints";

export type { ResearchTopicApplicationItem, ResearchTopicItem, ResearchTopicScope };

const BASE = "/api/v1/research-topics";
const APPLICATIONS_PAGE_SIZE = 50;

const topicPath = (id: string) => `${BASE}/${encodeURIComponent(id)}`;
const applicationPath = (topicId: string, id: string) =>
  `${topicPath(topicId)}/applications/${encodeURIComponent(id)}`;

export function listResearchTopics(
  params: { scope: ResearchTopicScope; q: string; page: number; size: number },
  signal?: AbortSignal,
): Promise<ResearchPage<ResearchTopicItem>> {
  return requestJson(withQuery(BASE, params), { signal });
}

export function createResearchTopic(body: { title: string; summary: string }) {
  return requestJson<unknown>(BASE, { method: "POST", body });
}

export function updateResearchTopic(
  id: string,
  body: { title: string; summary: string } | { status: "CLOSED" },
) {
  return requestJson<unknown>(topicPath(id), { method: "PATCH", body });
}

export function listTopicApplications(
  topicId: string,
  signal?: AbortSignal,
): Promise<ResearchPage<ResearchTopicApplicationItem>> {
  return requestJson(
    withQuery(`${topicPath(topicId)}/applications`, { size: APPLICATIONS_PAGE_SIZE }),
    { signal },
  );
}

export function applyToTopic(topicId: string, message: string) {
  return requestJson<unknown>(`${topicPath(topicId)}/applications`, {
    method: "POST",
    body: { message },
  });
}

export function decideTopicApplication(
  topicId: string,
  id: string,
  accept: boolean,
  reason: string,
) {
  const body = reason.trim() === "" ? { accept } : { accept, reason: reason.trim() };
  return requestJson<unknown>(applicationPath(topicId, id), { method: "PATCH", body });
}

export function withdrawTopicApplication(topicId: string, id: string) {
  return requestJson<unknown>(applicationPath(topicId, id), { method: "DELETE" });
}
