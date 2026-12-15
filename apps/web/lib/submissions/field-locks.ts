// Bộ lưu trữ khóa trường (QT7, API-30, API-31) dùng chung với Realtime (heartbeat WS-19) nên cài đặt
// nằm ở `@ud-nexus/core`; Web chỉ nối client ioredis vào đó.
import {
  createRedisSubmissionFieldLockStore as createStore,
  type RedisFieldLockStoreOptions,
  type SubmissionFieldLockStore,
} from "@ud-nexus/core";
import type Redis from "ioredis";

export type {
  AcquireFieldLockResult,
  ActiveFieldLock,
  ReleaseFieldLockResult,
  RenewFieldLockResult,
  SubmissionFieldLockStore,
} from "@ud-nexus/core";

export function createRedisSubmissionFieldLockStore(
  redis: Redis,
  options: RedisFieldLockStoreOptions = {},
): SubmissionFieldLockStore {
  return createStore(redis, options);
}
