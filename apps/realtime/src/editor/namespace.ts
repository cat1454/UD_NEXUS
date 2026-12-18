// Namespace /editor: khóa chỉnh sửa theo trường và đồng bộ bản nháp của hồ sơ dự thi
// (U07, QT7, WS-18 → WS-21, T-056). Khóa nằm ở Redis (xem `@ud-nexus/core` field-lock-store); Web đổi
// khóa/bản nháp qua REST rồi phát tin Pub/Sub, ở đây chỉ chuyển cho đúng phòng của bài nộp.
//
// Chủ khóa là người dùng (API-30/31): hai tab của cùng một người dùng chia sẻ khóa, nên tab này nhả khóa
// thì tab kia cũng mất khóa. Mất kết nối không nhả khóa: khóa tự hết hạn sau 60 giây, đủ để nối lại.
import {
  ApiError,
  EDITOR_EVENTS,
  SYSTEM_ROLES,
  editorJoinSubmissionSchema,
  editorLockHeartbeatSchema,
  editorSubmissionRoom,
  resolveCorrelationId,
  toSocketError,
  validationError,
  type ActiveFieldLock,
  type EditorBridgeMessage,
  type FieldLockChangedPayload,
  type RenewableFieldLockStore,
} from "@ud-nexus/core";

import type { DefaultEventsMap, Socket } from "socket.io";

import { authorizeSocket, type FindPrincipal } from "../access";
import type { DropNamespace, DropSocketData } from "../drop/namespace";

import type { EditorStore } from "./store";

type EditorSocket = Socket<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  DropSocketData & { correlationId?: string }
>;

export interface EditorNamespaceDeps {
  readonly store: EditorStore;
  readonly lockStore: RenewableFieldLockStore;
  readonly findPrincipal: FindPrincipal;
  readonly now: () => Date;
  readonly logger: { readonly error: (message: string, error?: unknown) => void };
}

const SIGNED_IN = { scope: "system", systemRoles: SYSTEM_ROLES } as const;
const ROOM_PREFIX = editorSubmissionRoom("");

interface KnownLock {
  readonly userId: string;
  readonly lockedBy: string;
  readonly expiresAt: string;
}

function redisUnavailable(error: unknown): ApiError {
  return new ApiError("SERVICE_NOT_READY", {
    message: "Dịch vụ khóa trường trên Redis tạm thời không khả dụng.",
    hint: "Thử lại sau vài giây; khóa đang giữ vẫn tự hết hạn sau 60 giây nếu không gia hạn được.",
    cause: error,
  });
}

function toLockPayload(submissionId: string, lock: ActiveFieldLock): FieldLockChangedPayload {
  return {
    submissionId,
    fieldKey: lock.fieldKey,
    lockedBy: lock.lockedBy,
    expiresAt: lock.expiresAt,
  };
}

export function createEditorHandlers(nsp: DropNamespace, deps: EditorNamespaceDeps) {
  /** Trạng thái khóa đã phát cho socket của tiến trình này, theo bài nộp; để phát khóa hết hạn. */
  const known = new Map<string, Map<string, KnownLock>>();
  /** Tăng mỗi khi tin Pub/Sub đổi trạng thái, để lượt đối chiếu đang đọc dở bỏ kết quả cũ. */
  const generations = new Map<string, number>();
  const pending = new Set<Promise<unknown>>();
  let isClosing = false;

  function track(task: Promise<unknown>): void {
    pending.add(task);
    void task.finally(() => pending.delete(task));
  }

  const hasLocalSockets = (submissionId: string): boolean =>
    nsp.adapter.rooms.has(editorSubmissionRoom(submissionId));

  const emitLocal = (submissionId: string, event: string, payload: object): void => {
    nsp.local.to(editorSubmissionRoom(submissionId)).emit(event, payload);
  };

  const bump = (submissionId: string): void => {
    generations.set(submissionId, (generations.get(submissionId) ?? 0) + 1);
  };

  function knownOf(submissionId: string): Map<string, KnownLock> {
    let locks = known.get(submissionId);
    if (locks === undefined) {
      locks = new Map();
      known.set(submissionId, locks);
    }
    return locks;
  }

  /** WS-20 từ tin Pub/Sub của Web (giữ, gia hạn qua API-30, nhả qua API-31). */
  function applyLockMessage(message: Extract<EditorBridgeMessage, { type: "field_lock_changed" }>) {
    const { submissionId, fieldKey } = message;
    if (!hasLocalSockets(submissionId)) return;
    bump(submissionId);
    const locks = knownOf(submissionId);
    if (message.lockedBy === null || message.expiresAt === null) {
      // Đã phát khóa hết hạn rồi thì không phát lại lần nhả.
      if (!locks.delete(fieldKey)) return;
      emitLocal(submissionId, EDITOR_EVENTS.fieldLockChanged, {
        submissionId,
        fieldKey,
        lockedBy: null,
        expiresAt: null,
      } satisfies FieldLockChangedPayload);
      return;
    }
    locks.set(fieldKey, {
      userId: message.lockedByUserId ?? "",
      lockedBy: message.lockedBy,
      expiresAt: message.expiresAt,
    });
    emitLocal(submissionId, EDITOR_EVENTS.fieldLockChanged, {
      submissionId,
      fieldKey,
      lockedBy: message.lockedBy,
      expiresAt: message.expiresAt,
    } satisfies FieldLockChangedPayload);
  }

  // Kiểm quyền trước từng tin, giữ thứ tự Pub/Sub trong cùng một phòng khi CSDL phản hồi chậm.
  const deliveries = new Map<string, Promise<void>>();
  function onBridgeMessage(message: EditorBridgeMessage): void {
    const { submissionId } = message;
    if (isClosing || !hasLocalSockets(submissionId)) return;
    const previous = deliveries.get(submissionId) ?? Promise.resolve();
    const delivery = previous
      .then(async () => {
        if (isClosing || !hasLocalSockets(submissionId)) return;
        if (await evictFormerMembers([submissionId])) deliver(message);
      })
      .catch((error: unknown) => {
        deps.logger.error("[realtime] Không chuyển được sự kiện hồ sơ", error);
      });
    deliveries.set(submissionId, delivery);
    track(
      delivery.then(() => {
        if (deliveries.get(submissionId) === delivery) deliveries.delete(submissionId);
      }),
    );
  }

  function deliver(message: EditorBridgeMessage): void {
    if (isClosing) return;
    if (message.type === "field_lock_changed") {
      applyLockMessage(message);
      return;
    }
    if (!hasLocalSockets(message.submissionId)) return;
    for (const fieldKey of message.fieldKeys) {
      emitLocal(message.submissionId, EDITOR_EVENTS.draftUpdated, {
        submissionId: message.submissionId,
        fieldKey,
        version: message.version,
        updatedBy: message.updatedBy,
      });
    }
  }

  /** CSDL lỗi thì giữ phòng nhưng ngừng phát cho đến khi kiểm lại được quyền. */
  async function evictFormerMembers(submissionIds: readonly string[]): Promise<boolean> {
    if (submissionIds.length === 0) return true;
    let members: ReadonlyMap<string, ReadonlySet<string>>;
    try {
      members = await deps.store.activeMemberIds(submissionIds);
    } catch (error) {
      deps.logger.error("[realtime] Không kiểm lại được thành viên đội của các phòng hồ sơ", error);
      return false;
    }
    for (const submissionId of submissionIds) {
      const allowed = members.get(submissionId);
      const room = editorSubmissionRoom(submissionId);
      for (const socket of await nsp.local.in(room).fetchSockets()) {
        if (allowed?.has(socket.data.userId) !== true) socket.leave(room);
      }
    }
    return true;
  }

  /** Đối chiếu với Redis để phát khóa hết hạn và bù tin bị lỡ. */
  async function reconcile(): Promise<void> {
    const submissionIds = [...nsp.adapter.rooms.keys()]
      .filter((room) => room.startsWith(ROOM_PREFIX) && room.length > ROOM_PREFIX.length)
      .map((room) => room.slice(ROOM_PREFIX.length));
    for (const stale of [...known.keys()]) {
      if (!submissionIds.includes(stale)) {
        known.delete(stale);
        generations.delete(stale);
      }
    }
    const snapshots: {
      submissionId: string;
      generation: number;
      active: readonly ActiveFieldLock[];
    }[] = [];
    for (const submissionId of submissionIds) {
      if (isClosing) return;
      const generation = generations.get(submissionId) ?? 0;
      let active: readonly ActiveFieldLock[];
      try {
        active = await deps.lockStore.listActive(submissionId, deps.now());
      } catch (error) {
        deps.logger.error(
          `[realtime] Không đối chiếu được khóa của bài nộp ${submissionId}`,
          error,
        );
        continue;
      }
      snapshots.push({ submissionId, generation, active });
    }
    // Kiểm quyền sau khi đọc Redis để không phát khóa mới dựa trên danh sách thành viên cũ.
    if (!(await evictFormerMembers(submissionIds)) || isClosing) return;
    for (const { submissionId, generation, active } of snapshots) {
      if ((generations.get(submissionId) ?? 0) !== generation || !hasLocalSockets(submissionId)) {
        continue;
      }
      const locks = knownOf(submissionId);
      const activeKeys = new Set(active.map((lock) => lock.fieldKey));
      for (const fieldKey of [...locks.keys()]) {
        if (activeKeys.has(fieldKey)) continue;
        locks.delete(fieldKey);
        emitLocal(submissionId, EDITOR_EVENTS.fieldLockChanged, {
          submissionId,
          fieldKey,
          lockedBy: null,
          expiresAt: null,
        } satisfies FieldLockChangedPayload);
      }
      for (const lock of active) {
        const before = locks.get(lock.fieldKey);
        locks.set(lock.fieldKey, {
          userId: lock.lockedByUserId,
          lockedBy: lock.lockedBy,
          expiresAt: lock.expiresAt,
        });
        // Gia hạn cùng chủ khóa thì im lặng; chỉ phát khi khóa mới hoặc đổi chủ.
        if (before?.userId === lock.lockedByUserId) continue;
        emitLocal(submissionId, EDITOR_EVENTS.fieldLockChanged, toLockPayload(submissionId, lock));
      }
    }
  }

  async function requireMember(socket: EditorSocket, submissionId: string): Promise<void> {
    if (!(await deps.store.isTeamMember(submissionId, socket.data.userId))) {
      throw new ApiError("NOT_FOUND");
    }
  }

  /** WS-18: vào phòng của bài nộp, nhận trạng thái khóa hiện có. Gọi lại khi nối lại sau mất kết nối. */
  async function joinSubmission(socket: EditorSocket, body: unknown) {
    const { submissionId } = parseBody(editorJoinSubmissionSchema, body);
    await requireMember(socket, submissionId);
    // Vào phòng trước khi đọc khóa: tin đến trong lúc đọc vẫn tới socket này, không có khoảng hở.
    await socket.join(editorSubmissionRoom(submissionId));
    let active: readonly ActiveFieldLock[];
    try {
      active = await deps.lockStore.listActive(submissionId, deps.now());
    } catch (error) {
      await socket.leave(editorSubmissionRoom(submissionId));
      throw redisUnavailable(error);
    }
    if (!known.has(submissionId)) {
      const locks = knownOf(submissionId);
      for (const lock of active) {
        locks.set(lock.fieldKey, {
          userId: lock.lockedByUserId,
          lockedBy: lock.lockedBy,
          expiresAt: lock.expiresAt,
        });
      }
    }
    return {
      submissionId,
      locks: active.map((lock) => ({
        fieldKey: lock.fieldKey,
        lockedBy: lock.lockedBy,
        expiresAt: lock.expiresAt,
      })),
    };
  }

  /** WS-19: gia hạn khóa 60 giây thêm cho người đang giữ. Mất khóa thì báo lỗi để client giữ lại qua API-30. */
  async function lockHeartbeat(socket: EditorSocket, body: unknown) {
    const { submissionId, fieldKey, editorId } = parseBody(editorLockHeartbeatSchema, body);
    await requireMember(socket, submissionId);
    let result;
    try {
      result = await deps.lockStore.renew({
        editorId,
        submissionId,
        fieldKey,
        userId: socket.data.userId,
        now: deps.now(),
      });
    } catch (error) {
      throw redisUnavailable(error);
    }
    if (result.status === "RENEWED") {
      return { fieldKey, expiresAt: result.lock.expiresAt };
    }
    if (result.status === "NOT_FOUND") {
      throw new ApiError("NOT_FOUND", {
        message: "Khóa chỉnh sửa của trường không còn hiệu lực.",
        hint: "Giữ lại khóa bằng POST /submissions/{submissionId}/field-locks trước khi sửa tiếp.",
      });
    }
    const holder = await findHolder(submissionId, fieldKey);
    throw new ApiError("FIELD_LOCKED", {
      details: {
        fieldKey,
        ...(holder ? { lockedBy: holder.lockedBy, expiresAt: holder.expiresAt } : {}),
      },
    });
  }

  async function findHolder(submissionId: string, fieldKey: string) {
    try {
      const active = await deps.lockStore.listActive(submissionId, deps.now());
      return active.find((lock) => lock.fieldKey === fieldKey);
    } catch {
      return undefined;
    }
  }

  /** Kiểm lại phiên ở mỗi sự kiện (guard T-029), trả kết quả hoặc lỗi qua ack. */
  function listen(socket: EditorSocket, event: string, run: (body: unknown) => Promise<object>) {
    socket.on(event, (...args: unknown[]) => {
      const last = args.at(-1);
      const ack = typeof last === "function" ? (last as (reply: object) => void) : undefined;
      const body = ack !== undefined && args.length === 1 ? undefined : args[0];
      const correlationId = socket.data.correlationId ?? resolveCorrelationId(null);

      const handled = (async () => {
        const decision = await authorizeSocket(
          socket.data,
          SIGNED_IN,
          deps.findPrincipal,
          deps.now(),
        );
        if (decision !== "ALLOW") {
          ack?.(toSocketError(new ApiError("UNAUTHENTICATED"), correlationId));
          socket.disconnect(true);
          return;
        }
        const reply = await run(body);
        ack?.(reply);
      })().catch((error: unknown) => {
        if (!(error instanceof ApiError)) {
          deps.logger.error(
            `[realtime] Lỗi khi xử lý ${event} (correlationId=${correlationId})`,
            error,
          );
        }
        ack?.(toSocketError(error, correlationId));
      });
      track(handled);
    });
  }

  function onConnection(socket: EditorSocket): void {
    listen(socket, EDITOR_EVENTS.joinSubmission, (body) => joinSubmission(socket, body));
    listen(socket, EDITOR_EVENTS.lockHeartbeat, (body) => lockHeartbeat(socket, body));
  }

  async function close(): Promise<void> {
    isClosing = true;
    while (pending.size > 0) await Promise.allSettled([...pending]);
  }

  const tick = async (): Promise<void> => {
    if (isClosing) return;
    const task = reconcile();
    track(task.catch(() => undefined));
    await task;
  };

  return { onConnection, onBridgeMessage, tick, close };
}

function parseBody<T>(
  schema: {
    safeParse: (
      value: unknown,
    ) =>
      { success: true; data: T } | { success: false; error: Parameters<typeof validationError>[1] };
  },
  body: unknown,
): T {
  const result = schema.safeParse(body);
  if (!result.success) throw validationError("body", result.error);
  return result.data;
}
