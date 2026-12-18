import type { ErrorCode } from "@ud-nexus/core";

export interface SocketEventObservation {
  readonly event: "message";
  readonly operationId: string;
  readonly correlationId: string;
  readonly status: number;
  readonly userId: string;
  readonly startedAt: number;
  readonly errorCode?: ErrorCode;
}
