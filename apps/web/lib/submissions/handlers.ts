// Bộ xử lý soạn hồ sơ đa vòng, tự lưu, khóa trường & lịch sử phiên bản (U07, QT7, D14, T-055):
// API-28 GET, API-167 POST (khởi tạo DRAFT idempotent), API-29 PATCH (tự lưu + LOCAL_RECOVERY),
// API-30 POST & API-31 DELETE (khóa trường Redis 60s), API-32 GET & API-33 POST (lịch sử & khôi phục).
import {
  ApiError,
  canSaveDraftSize,
  SUBMISSION_DRAFT_MAX_BODY_BYTES,
  buildDraftVersionContent,
  buildDropTakeawayInitialFields,
  checkRoundAllowsSubmissionInit,
  checkSubmissionEditable,
  extractDraftPayloadFromVersionContent,
  findModifiedDraftKeys,
  normalizeDraftLinkUrl,
  isLinkFixWindowOpen,
  officialLinkCheckSchema,
  pageMeta,
  toSkipTake,
  type DraftLinkSnapshot,
  type SubmissionStatus,
  type SubmissionVersionSource,
  AUTOSAVE_VERSION_CAP,
  LOCAL_RECOVERY_VERSION_CAP,
  MANUAL_VERSION_CAP,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { lockTeamForUpdate } from "@/lib/locks/team";

import type {
  acquireSubmissionFieldLockEndpoint,
  initRoundSubmissionEndpoint,
  listSubmissionVersionsEndpoint,
  openRoundSubmissionEndpoint,
  releaseSubmissionFieldLockEndpoint,
  restoreSubmissionVersionEndpoint,
  saveSubmissionDraftEndpoint,
} from "./endpoints";
import type { ActiveFieldLock, SubmissionFieldLockStore } from "./field-locks";
import { lockSubmissionForUpdate } from "@/lib/locks/submission";
import { logDiagnostic } from "@/lib/api/telemetry";

export interface FieldLockChangedEvent {
  readonly submissionId: string;
  readonly fieldKey: string;
  readonly lockedBy: string | null;
  readonly lockedByUserId: string | null;
  readonly expiresAt: string | null;
}

export interface DraftUpdatedEvent {
  readonly submissionId: string;
  readonly version: number;
  readonly modifiedFieldKeys: readonly string[];
  readonly updatedByUserId: string;
  /** Tên thành viên hiển thị ở WS-21 (`updatedBy`). */
  readonly updatedBy: string;
}

export interface SubmissionDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly fieldLockStore: () => SubmissionFieldLockStore;
  /** Hook phát (qua Redis Pub/Sub tới /editor, T-056) sự kiện WS-20 `field_lock_changed`. */
  readonly onFieldLockChanged?: (event: FieldLockChangedEvent) => Promise<void> | void;
  /** Hook phát (qua Redis Pub/Sub tới /editor, T-056) sự kiện WS-21 `draft_updated`. */
  readonly onDraftUpdated?: (event: DraftUpdatedEvent) => Promise<void> | void;
}

type DbClient = PrismaClient | Prisma.TransactionClient;

const SUBMISSION_LINK_SELECT = {
  id: true,
  fieldKey: true,
  url: true,
  host: true,
  checkStatus: true,
  failureReason: true,
  checkedAt: true,
} as const satisfies Prisma.SubmissionLinkSelect;

const SUBMISSION_FILE_SELECT = {
  id: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  scanStatus: true,
  uploadedById: true,
  createdAt: true,
} as const satisfies Prisma.SubmissionFileSelect;

type SubmissionLinkRow = Prisma.SubmissionLinkGetPayload<{
  select: typeof SUBMISSION_LINK_SELECT;
}>;

type SubmissionFileRow = Prisma.SubmissionFileGetPayload<{
  select: typeof SUBMISSION_FILE_SELECT;
}>;

const SUBMISSION_DETAIL_INCLUDE = {
  round: {
    select: {
      submissionDeadline: true,
    },
  },
  links: {
    select: SUBMISSION_LINK_SELECT,
    orderBy: [{ fieldKey: "asc" as const }],
  },
  files: {
    where: { removedAt: null },
    select: SUBMISSION_FILE_SELECT,
    orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],
  },
} as const satisfies Prisma.SubmissionInclude;

type SubmissionDetailRow = Prisma.SubmissionGetPayload<{
  include: typeof SUBMISSION_DETAIL_INCLUDE;
}>;

export function createOpenRoundSubmissionHandler(
  deps: Pick<SubmissionDeps, "prisma" | "now" | "fieldLockStore">,
): ApiHandler<typeof openRoundSubmissionEndpoint> {
  return async ({ params, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);

    const scope = await loadTeamRoundScope(prisma, params.teamId, params.roundId, session.userId);
    if (scope === null) {
      throw new ApiError("NOT_FOUND");
    }

    const submission = await prisma.submission.findUnique({
      where: {
        teamId_roundId: { teamId: scope.team.id, roundId: scope.round.id },
      },
      include: SUBMISSION_DETAIL_INCLUDE,
    });
    if (submission === null) {
      throw new ApiError("NOT_FOUND");
    }

    const payload = await buildSubmissionDetailResponse(
      prisma,
      submission,
      deps.fieldLockStore(),
      now,
      correlationId,
    );
    return Response.json(payload, { status: 200 });
  };
}

export function createInitRoundSubmissionHandler(
  deps: Pick<SubmissionDeps, "prisma" | "now" | "fieldLockStore">,
): ApiHandler<typeof initRoundSubmissionEndpoint> {
  return async ({ params, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);

    const result = await prisma.$transaction(async (tx) => {
      const [teamHint, roundHint] = await Promise.all([
        tx.team.findUnique({ where: { id: params.teamId }, select: { competitionId: true } }),
        tx.round.findUnique({ where: { id: params.roundId }, select: { competitionId: true } }),
      ]);
      if (
        teamHint === null ||
        roundHint === null ||
        teamHint.competitionId !== roundHint.competitionId
      ) {
        throw new ApiError("NOT_FOUND");
      }

      // Match round transitions and official submission writes: competition -> round -> team.
      const lockedCompetition = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM competitions WHERE id = ${teamHint.competitionId}::uuid FOR SHARE
      `;
      if (lockedCompetition.length !== 1) throw new ApiError("NOT_FOUND");
      const lockedRound = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM rounds
        WHERE id = ${params.roundId}::uuid
          AND competition_id = ${teamHint.competitionId}::uuid
        FOR SHARE
      `;
      if (lockedRound.length !== 1) throw new ApiError("NOT_FOUND");
      await lockTeamForUpdate(tx, params.teamId);
      await tx.$queryRaw`SELECT id FROM teams WHERE id = ${params.teamId}::uuid FOR SHARE`;
      const scope = await loadTeamRoundScope(tx, params.teamId, params.roundId, session.userId);
      if (scope === null) {
        throw new ApiError("NOT_FOUND");
      }

      if (scope.team.status === "WITHDRAWN") {
        throw new ApiError("CONFLICT", {
          message: "Đội đã rút khỏi cuộc thi nên không thể khởi tạo hồ sơ dự thi.",
          hint: "Hồ sơ của đội đã rút không thể mở mới.",
        });
      }

      const hasEligiblePreviousRound = await hasEligiblePreviousRoundResult(
        tx,
        scope.team.competitionId,
        scope.team.id,
        scope.round.seq,
      );
      if (!hasEligiblePreviousRound) {
        throw new ApiError("CONFLICT", {
          message: "Đội chưa đủ điều kiện khởi tạo hồ sơ ở vòng này.",
          hint: "Chỉ đội đủ điều kiện từ vòng liền trước mới được dự thi.",
        });
      }

      const existing = await tx.submission.findUnique({
        where: {
          teamId_roundId: { teamId: scope.team.id, roundId: scope.round.id },
        },
        include: SUBMISSION_DETAIL_INCLUDE,
      });
      if (existing !== null) {
        return { httpStatus: 200 as const, submission: existing };
      }

      const decision = checkRoundAllowsSubmissionInit({
        teamStatus: scope.team.status,
        competitionStatus: scope.team.competition.status,
        roundStatus: scope.round.status,
        submissionDeadline: scope.round.submissionDeadline,
        hasEligiblePreviousRound,
        now: deps.now(),
      });
      if (!decision.allowed) {
        throw new ApiError(decision.errorCode, {
          message: decision.message,
          hint: decision.hint,
        });
      }

      const inserted = await tx.submission.createMany({
        data: [{ teamId: scope.team.id, roundId: scope.round.id }],
        skipDuplicates: true,
      });

      const submission = await tx.submission.findUniqueOrThrow({
        where: {
          teamId_roundId: { teamId: scope.team.id, roundId: scope.round.id },
        },
        include: SUBMISSION_DETAIL_INCLUDE,
      });

      if (inserted.count > 0 && scope.team.source === "DROP_SESSION") {
        const seeded = await seedDropTakeawayInitialVersion(tx, {
          submissionId: submission.id,
          teamId: scope.team.id,
          createdFromRoomId: scope.team.createdFromRoomId,
          createdById: session.userId,
        });
        if (seeded) {
          const updated = await tx.submission.findUniqueOrThrow({
            where: { id: submission.id },
            include: SUBMISSION_DETAIL_INCLUDE,
          });
          return {
            httpStatus: 201 as const,
            submission: updated,
          };
        }
      }

      return {
        httpStatus: inserted.count > 0 ? (201 as const) : (200 as const),
        submission,
      };
    });

    const payload = await buildSubmissionDetailResponse(
      prisma,
      result.submission,
      deps.fieldLockStore(),
      deps.now(),
      correlationId,
    );
    return Response.json(payload, { status: result.httpStatus });
  };
}

export function createSaveSubmissionDraftHandler(
  deps: Pick<SubmissionDeps, "prisma" | "now" | "fieldLockStore" | "onDraftUpdated">,
): ApiHandler<typeof saveSubmissionDraftEndpoint> {
  return async ({ params, body, bodyBytes = 0, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);

    const normalizedIncomingLinks =
      body.links === undefined
        ? undefined
        : body.links.map((item) => {
            const normalized = normalizeDraftLinkUrl(item.url);
            if (normalized === null) {
              throw new ApiError("VALIDATION_ERROR", {
                details: {
                  fields: [
                    {
                      location: "body",
                      field: "links",
                      message: "Đường dẫn tài liệu phải dùng giao thức https:// hợp lệ.",
                    },
                  ],
                },
              });
            }
            return { fieldKey: item.fieldKey, ...normalized };
          });

    const lockStore = deps.fieldLockStore();

    const txResult = await prisma.$transaction(async (tx) => {
      await lockSubmissionForUpdate(tx, params.submissionId);

      const submission = await loadAuthorizedSubmissionForWrite(
        tx,
        params.submissionId,
        session.userId,
      );
      if (submission === null) {
        throw new ApiError("NOT_FOUND");
      }

      const lockedNow = deps.now();
      const editCheck = checkSubmissionEditable({
        teamStatus: submission.team.status,
        competitionStatus: submission.round.competition.status,
        hasEligiblePreviousRound: submission.hasEligiblePreviousRound,
        submissionStatus: submission.status,
        roundStatus: submission.round.status,
        submissionDeadline: submission.round.submissionDeadline,
        now: lockedNow,
      });
      if (!editCheck.editable) {
        throw new ApiError(editCheck.errorCode, {
          message: editCheck.message,
          hint: editCheck.hint,
        });
      }

      if (body.baseVersion > submission.currentVersionNo) {
        throw new ApiError("CONFLICT", {
          message: "Phiên bản cơ sở vượt quá phiên bản hiện tại của hồ sơ.",
          hint: "Tải lại hồ sơ để lấy số phiên bản hiện hành trước khi lưu.",
        });
      }

      const currentVersionContent =
        submission.currentVersionNo > 0
          ? await findVersionContent(tx, submission.id, submission.currentVersionNo)
          : null;
      const currentPayload = extractDraftPayloadFromVersionContent(currentVersionContent);

      if (!canSaveDraftSize(currentPayload.fields, body.fields, bodyBytes)) {
        if (bodyBytes > SUBMISSION_DRAFT_MAX_BODY_BYTES) throw new ApiError("PAYLOAD_TOO_LARGE");
        throw new ApiError("VALIDATION_ERROR", {
          message: "Tổng nội dung vượt 500.000 ký tự.",
          hint: "Giữ bản cục bộ và rút ngắn nội dung trước khi lưu.",
        });
      }
      const nextVersionNo = await allocateNextVersionNo(tx, submission.id);

      // Xung đột phiên bản: giữ bản nháp của người gọi thành LOCAL_RECOVERY mà không ghi đè bản hiện hành,
      // trả kết quả conflict ra ngoài $transaction để bản ghi LOCAL_RECOVERY được COMMIT bền vững.
      if (body.baseVersion < submission.currentVersionNo) {
        await assertVersionCap(
          tx,
          submission.id,
          "LOCAL_RECOVERY",
          LOCAL_RECOVERY_VERSION_CAP,
          "Hồ sơ đã đạt giới hạn số bản lưu khôi phục xung đột.",
          "Tải lại phiên bản mới nhất của hồ sơ trước khi tiếp tục chỉnh sửa.",
        );
        const snapshotLinks: DraftLinkSnapshot[] =
          normalizedIncomingLinks !== undefined
            ? normalizedIncomingLinks.map(({ fieldKey, url }) => ({ fieldKey, url }))
            : submission.links.map(({ fieldKey, url }) => ({ fieldKey, url }));

        await tx.submissionVersion.create({
          data: {
            submissionId: submission.id,
            versionNo: nextVersionNo,
            content: buildDraftVersionContent(body.fields, snapshotLinks),
            source: "LOCAL_RECOVERY",
            createdById: session.userId,
          },
          select: { id: true },
        });

        return {
          outcome: "conflict" as const,
          currentVersion: submission.currentVersionNo,
          recoveryVersion: nextVersionNo,
        };
      }

      const modifiedKeys = findModifiedDraftKeys({
        currentFields: currentPayload.fields,
        currentLinks: submission.links.map(({ fieldKey, url }) => ({ fieldKey, url })),
        nextFields: body.fields,
        nextLinks:
          normalizedIncomingLinks === undefined
            ? undefined
            : normalizedIncomingLinks.map(({ fieldKey, url }) => ({ fieldKey, url })),
      });

      const activeLocks = await listFieldLocksStrictly(lockStore, submission.id, lockedNow);
      assertNoForeignFieldLock(activeLocks, modifiedKeys, session.userId);

      const syncedLinks =
        normalizedIncomingLinks === undefined
          ? submission.links
          : await syncDraftLinks(tx, submission.id, submission.links, normalizedIncomingLinks);

      const source = body.source ?? "AUTOSAVE";
      if (source === "MANUAL") {
        await assertVersionCap(
          tx,
          submission.id,
          "MANUAL",
          MANUAL_VERSION_CAP,
          "Hồ sơ đã đạt giới hạn số lần lưu thủ công.",
          "Dùng tự lưu (AUTOSAVE) cho các chỉnh sửa tiếp theo.",
        );
      }
      await tx.submissionVersion.create({
        data: {
          submissionId: submission.id,
          versionNo: nextVersionNo,
          content: buildDraftVersionContent(
            body.fields,
            syncedLinks.map(({ fieldKey, url }) => ({ fieldKey, url })),
          ),
          source,
          createdById: session.userId,
        },
        select: { id: true },
      });
      if (source === "AUTOSAVE") {
        await pruneOldAutosaves(tx, submission.id);
      }

      await tx.submission.update({
        where: { id: submission.id },
        data: { currentVersionNo: nextVersionNo },
        select: { id: true },
      });

      return {
        outcome: "saved" as const,
        submissionId: submission.id,
        version: nextVersionNo,
        modifiedFieldKeys: modifiedKeys,
      };
    });

    if (txResult.outcome === "conflict") {
      throw new ApiError("VERSION_CONFLICT", {
        details: {
          currentVersion: txResult.currentVersion,
          recoveryVersion: txResult.recoveryVersion,
        },
      });
    }

    await notifySafely(
      deps.onDraftUpdated,
      {
        submissionId: txResult.submissionId,
        version: txResult.version,
        modifiedFieldKeys: txResult.modifiedFieldKeys,
        updatedByUserId: session.userId,
        updatedBy: session.user.fullName,
      },
      correlationId,
    );

    return Response.json({ version: txResult.version }, { status: 200 });
  };
}

export function createAcquireSubmissionFieldLockHandler(
  deps: Pick<SubmissionDeps, "prisma" | "now" | "fieldLockStore" | "onFieldLockChanged">,
): ApiHandler<typeof acquireSubmissionFieldLockEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);
    const lockStore = deps.fieldLockStore();

    const { submissionId, lockResult } = await prisma.$transaction(async (tx) => {
      // Dùng chung lockSubmissionForUpdate với API-29/API-33 để tuần tự hóa việc đọc/ghi khóa trường trên Redis.
      await lockSubmissionForUpdate(tx, params.submissionId);

      const submission = await loadAuthorizedSubmissionForWrite(
        tx,
        params.submissionId,
        session.userId,
      );
      if (submission === null) {
        throw new ApiError("NOT_FOUND");
      }

      const lockedNow = deps.now();
      const editCheck = checkSubmissionEditable({
        teamStatus: submission.team.status,
        competitionStatus: submission.round.competition.status,
        hasEligiblePreviousRound: submission.hasEligiblePreviousRound,
        submissionStatus: submission.status,
        roundStatus: submission.round.status,
        submissionDeadline: submission.round.submissionDeadline,
        now: lockedNow,
      });
      if (!editCheck.editable) {
        throw new ApiError(editCheck.errorCode, {
          message: editCheck.message,
          hint: editCheck.hint,
        });
      }

      let acquiredResult;
      try {
        acquiredResult = await lockStore.acquireOrRenew({
          editorId: body.editorId,
          submissionId: submission.id,
          fieldKey: body.fieldKey,
          userId: session.userId,
          userName: session.user.fullName,
          now: deps.now(),
        });
      } catch (error) {
        throw new ApiError("SERVICE_NOT_READY", {
          message: "Dịch vụ khóa trường trên Redis tạm thời không khả dụng.",
          cause: error,
        });
      }

      return { submissionId: submission.id, lockResult: acquiredResult };
    });

    if (!lockResult.acquired) {
      throw new ApiError("FIELD_LOCKED", {
        details: {
          fieldKey: lockResult.lock.fieldKey,
          lockedBy: lockResult.lock.lockedBy,
          lockedByUserId: lockResult.lock.lockedByUserId,
          expiresAt: lockResult.lock.expiresAt,
        },
      });
    }

    await notifySafely(
      deps.onFieldLockChanged,
      {
        submissionId,
        fieldKey: lockResult.lock.fieldKey,
        lockedBy: lockResult.lock.lockedBy,
        lockedByUserId: lockResult.lock.lockedByUserId,
        expiresAt: lockResult.lock.expiresAt,
      },
      correlationId,
    );

    return Response.json(
      {
        fieldKey: lockResult.lock.fieldKey,
        expiresAt: lockResult.lock.expiresAt,
      },
      { status: 200 },
    );
  };
}

export function createReleaseSubmissionFieldLockHandler(
  deps: Pick<SubmissionDeps, "prisma" | "now" | "fieldLockStore" | "onFieldLockChanged">,
): ApiHandler<typeof releaseSubmissionFieldLockEndpoint> {
  return async ({ params, query, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);

    const normalizedSubmissionId = params.submissionId.trim().toLowerCase();
    const lockStore = deps.fieldLockStore();

    const releaseStatus = await prisma.$transaction(async (tx) => {
      await lockSubmissionForUpdate(tx, normalizedSubmissionId);

      const hasAccess = await hasSubmissionTeamAccess(tx, normalizedSubmissionId, session.userId);
      if (!hasAccess) {
        throw new ApiError("NOT_FOUND");
      }

      try {
        return await lockStore.release({
          editorId: query.editorId,
          submissionId: normalizedSubmissionId,
          fieldKey: params.fieldKey,
          userId: session.userId,
        });
      } catch (error) {
        throw new ApiError("SERVICE_NOT_READY", {
          message: "Dịch vụ khóa trường trên Redis tạm thời không khả dụng.",
          cause: error,
        });
      }
    });

    if (releaseStatus === "RETAINED") return new Response(null, { status: 204 });
    if (releaseStatus === "NOT_FOUND") {
      throw new ApiError("NOT_FOUND", {
        message: "Khóa chỉnh sửa của trường không tồn tại hoặc đã tự hết hạn.",
        hint: "Tải lại trạng thái hồ sơ để đồng bộ khóa trường hiện tại.",
      });
    }

    if (releaseStatus === "NOT_OWNER") {
      throw new ApiError("FORBIDDEN", {
        message: "Chỉ thành viên đang giữ khóa trường này mới được nhả khóa.",
        hint: "Chờ thành viên đang sửa hoàn tất hoặc hết thời hạn khóa 60 giây.",
      });
    }

    await notifySafely(
      deps.onFieldLockChanged,
      {
        submissionId: normalizedSubmissionId,
        fieldKey: params.fieldKey,
        lockedBy: null,
        lockedByUserId: null,
        expiresAt: null,
      },
      correlationId,
    );

    return new Response(null, { status: 204 });
  };
}

export function createListSubmissionVersionsHandler(
  deps: Pick<SubmissionDeps, "prisma" | "now">,
): ApiHandler<typeof listSubmissionVersionsEndpoint> {
  return async ({ params, query, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);

    const hasAccess = await hasSubmissionTeamAccess(prisma, params.submissionId, session.userId);
    if (!hasAccess) {
      throw new ApiError("NOT_FOUND");
    }

    const { skip, take } = toSkipTake(query);
    const [total, versions] = await Promise.all([
      prisma.submissionVersion.count({ where: { submissionId: params.submissionId } }),
      prisma.submissionVersion.findMany({
        where: { submissionId: params.submissionId },
        orderBy: [{ versionNo: "desc" }],
        skip,
        take,
        select: {
          versionNo: true,
          source: true,
          createdAt: true,
          createdBy: {
            select: { id: true, fullName: true },
          },
        },
      }),
    ]);

    return Response.json({
      data: versions.map((item) => ({
        version: item.versionNo,
        createdBy: item.createdBy,
        createdAt: item.createdAt.toISOString(),
        source: item.source as SubmissionVersionSource,
      })),
      meta: pageMeta(query, total),
    });
  };
}

export function createRestoreSubmissionVersionHandler(
  deps: Pick<SubmissionDeps, "prisma" | "now" | "fieldLockStore" | "onDraftUpdated">,
): ApiHandler<typeof restoreSubmissionVersionEndpoint> {
  return async ({ params, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);
    const lockStore = deps.fieldLockStore();

    const restored = await prisma.$transaction(async (tx) => {
      await lockSubmissionForUpdate(tx, params.submissionId);

      const submission = await loadAuthorizedSubmissionForWrite(
        tx,
        params.submissionId,
        session.userId,
      );
      if (submission === null) {
        throw new ApiError("NOT_FOUND");
      }

      const lockedNow = deps.now();
      const editCheck = checkSubmissionEditable({
        teamStatus: submission.team.status,
        competitionStatus: submission.round.competition.status,
        hasEligiblePreviousRound: submission.hasEligiblePreviousRound,
        submissionStatus: submission.status,
        roundStatus: submission.round.status,
        submissionDeadline: submission.round.submissionDeadline,
        now: lockedNow,
      });
      if (!editCheck.editable) {
        throw new ApiError(editCheck.errorCode, {
          message: editCheck.message,
          hint: editCheck.hint,
        });
      }

      const targetVersion = await tx.submissionVersion.findUnique({
        where: {
          submissionId_versionNo: {
            submissionId: submission.id,
            versionNo: params.version,
          },
        },
        select: { content: true },
      });
      if (targetVersion === null) {
        throw new ApiError("NOT_FOUND", {
          message: "Không tìm thấy phiên bản cần khôi phục.",
          hint: "Kiểm tra lại danh sách lịch sử phiên bản của hồ sơ.",
        });
      }

      const targetPayload = extractDraftPayloadFromVersionContent(targetVersion.content);
      const currentVersionContent =
        submission.currentVersionNo > 0
          ? await findVersionContent(tx, submission.id, submission.currentVersionNo)
          : null;
      const currentPayload = extractDraftPayloadFromVersionContent(currentVersionContent);

      const modifiedKeys = findModifiedDraftKeys({
        currentFields: currentPayload.fields,
        currentLinks: submission.links.map(({ fieldKey, url }) => ({ fieldKey, url })),
        nextFields: targetPayload.fields,
        nextLinks: targetPayload.links,
      });

      const activeLocks = await listFieldLocksStrictly(lockStore, submission.id, lockedNow);
      assertNoForeignFieldLock(activeLocks, modifiedKeys, session.userId);

      const normalizedTargetLinks = targetPayload.links.flatMap((item) => {
        const normalized = normalizeDraftLinkUrl(item.url);
        return normalized === null ? [] : [{ fieldKey: item.fieldKey, ...normalized }];
      });
      const syncedLinks = await syncDraftLinks(
        tx,
        submission.id,
        submission.links,
        normalizedTargetLinks,
      );

      await assertVersionCap(
        tx,
        submission.id,
        "MANUAL",
        MANUAL_VERSION_CAP,
        "Hồ sơ đã đạt giới hạn số lần lưu thủ công và khôi phục.",
        "Chỉnh sửa trực tiếp bản nháp hiện hành thay vì tiếp tục khôi phục.",
      );
      const nextVersionNo = await allocateNextVersionNo(tx, submission.id);
      await tx.submissionVersion.create({
        data: {
          submissionId: submission.id,
          versionNo: nextVersionNo,
          content: buildDraftVersionContent(
            targetPayload.fields,
            syncedLinks.map(({ fieldKey, url }) => ({ fieldKey, url })),
          ),
          source: "MANUAL",
          createdById: session.userId,
        },
        select: { id: true },
      });

      // Giữ nguyên submission.status và submittedVersionNo theo D14 khi khôi phục thành nháp mới.
      await tx.submission.update({
        where: { id: submission.id },
        data: { currentVersionNo: nextVersionNo },
        select: { id: true },
      });

      return {
        submissionId: submission.id,
        version: nextVersionNo,
        restoredFromVersion: params.version,
        status: submission.status as SubmissionStatus,
        fields: targetPayload.fields,
        links: syncedLinks.map(serializeSubmissionLink),
        modifiedFieldKeys: modifiedKeys,
      };
    });

    await notifySafely(
      deps.onDraftUpdated,
      {
        submissionId: restored.submissionId,
        version: restored.version,
        modifiedFieldKeys: restored.modifiedFieldKeys,
        updatedByUserId: session.userId,
        updatedBy: session.user.fullName,
      },
      correlationId,
    );

    return Response.json(
      {
        version: restored.version,
        restoredFromVersion: restored.restoredFromVersion,
        status: restored.status,
        fields: restored.fields,
        links: restored.links,
      },
      { status: 200 },
    );
  };
}

async function seedDropTakeawayInitialVersion(
  tx: Prisma.TransactionClient,
  input: {
    readonly submissionId: string;
    readonly teamId: string;
    readonly createdFromRoomId: string | null;
    readonly createdById: string;
  },
): Promise<boolean> {
  if (input.createdFromRoomId === null) return false;

  const priorSubmissionCount = await tx.submission.count({
    where: { teamId: input.teamId, id: { not: input.submissionId } },
  });
  if (priorSubmissionCount > 0) return false;

  const room = await tx.dropRoom.findUnique({
    where: { id: input.createdFromRoomId },
    select: {
      kind: true,
      outcome: true,
      createdTeamId: true,
      session: { select: { promptSnapshot: true } },
      messages: {
        where: { isPinned: true, isHidden: false, piiFlagged: false, kind: "USER" },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { body: true },
      },
    },
  });

  const isValidSourceRoom =
    room !== null &&
    room.kind === "ONE_ON_ONE" &&
    room.outcome === "TEAM_FORMED" &&
    room.createdTeamId === input.teamId;
  if (!isValidSourceRoom) return false;

  const initialFields = buildDropTakeawayInitialFields({
    prompt: room.session.promptSnapshot,
    pinnedPoints: room.messages.map((m) => m.body),
  });
  if (Object.keys(initialFields).length === 0) return false;

  await tx.submissionVersion.create({
    data: {
      submissionId: input.submissionId,
      versionNo: 1,
      content: buildDraftVersionContent(initialFields, []),
      source: "DROP_TAKEAWAY",
      createdById: input.createdById,
    },
    select: { id: true },
  });
  await tx.submission.update({
    where: { id: input.submissionId },
    data: { currentVersionNo: 1 },
    select: { id: true },
  });
  return true;
}

async function loadTeamRoundScope(db: DbClient, teamId: string, roundId: string, userId: string) {
  const [team, round] = await Promise.all([
    db.team.findUnique({
      where: { id: teamId },
      select: {
        id: true,
        competitionId: true,
        status: true,
        source: true,
        createdFromRoomId: true,
        competition: {
          select: { status: true },
        },
        members: {
          where: { userId, leftAt: null },
          select: { id: true },
        },
      },
    }),
    db.round.findUnique({
      where: { id: roundId },
      select: {
        id: true,
        competitionId: true,
        seq: true,
        status: true,
        submissionDeadline: true,
      },
    }),
  ]);

  if (team === null || round === null || team.competitionId !== round.competitionId) {
    return null;
  }
  if (team.members.length === 0) {
    return null;
  }
  return { team, round };
}

async function hasSubmissionTeamAccess(
  db: DbClient,
  submissionId: string,
  userId: string,
): Promise<boolean> {
  const found = await db.submission.findFirst({
    where: {
      id: submissionId,
      team: {
        members: {
          some: { userId, leftAt: null },
        },
      },
    },
    select: { id: true },
  });
  return found !== null;
}

export async function hasEligiblePreviousRoundResult(
  db: DbClient,
  competitionId: string,
  teamId: string,
  roundSeq: number,
): Promise<boolean> {
  if (roundSeq <= 1) return true;
  const previousRound = await db.round.findUnique({
    where: { competitionId_seq: { competitionId, seq: roundSeq - 1 } },
    select: { id: true },
  });
  if (previousRound === null) return false;
  const result = await db.competitionResult.findUnique({
    where: { roundId_teamId: { roundId: previousRound.id, teamId } },
    select: { status: true, outcome: true },
  });
  return result?.status === "PUBLISHED" && result.outcome === "ADVANCED";
}

async function loadAuthorizedSubmissionForWrite(
  db: DbClient,
  submissionId: string,
  userId: string,
) {
  const submission = await db.submission.findUnique({
    where: { id: submissionId },
    select: {
      id: true,
      status: true,
      currentVersionNo: true,
      team: {
        select: {
          id: true,
          competitionId: true,
          status: true,
          members: {
            where: { userId, leftAt: null },
            select: { id: true },
          },
        },
      },
      round: {
        select: {
          seq: true,
          status: true,
          submissionDeadline: true,
          competition: {
            select: { status: true },
          },
        },
      },
      links: {
        select: SUBMISSION_LINK_SELECT,
        orderBy: [{ fieldKey: "asc" as const }],
      },
    },
  });

  if (submission === null || submission.team.members.length === 0) {
    return null;
  }

  const hasEligiblePreviousRound = await hasEligiblePreviousRoundResult(
    db,
    submission.team.competitionId,
    submission.team.id,
    submission.round.seq,
  );
  return { ...submission, hasEligiblePreviousRound };
}

export async function findVersionContent(db: DbClient, submissionId: string, versionNo: number) {
  const version = await db.submissionVersion.findUnique({
    where: {
      submissionId_versionNo: { submissionId, versionNo },
    },
    select: { content: true },
  });
  return version?.content ?? null;
}

export async function allocateNextVersionNo(
  tx: Prisma.TransactionClient,
  submissionId: string,
): Promise<number> {
  const agg = await tx.submissionVersion.aggregate({
    where: { submissionId },
    _max: { versionNo: true },
  });
  return (agg._max.versionNo ?? 0) + 1;
}

async function syncDraftLinks(
  tx: Prisma.TransactionClient,
  submissionId: string,
  existingLinks: readonly SubmissionLinkRow[],
  incomingLinks: readonly {
    readonly fieldKey: string;
    readonly url: string;
    readonly host: string;
  }[],
): Promise<SubmissionLinkRow[]> {
  const existingByKey = new Map(existingLinks.map((link) => [link.fieldKey, link]));
  const incomingKeys = new Set(incomingLinks.map((link) => link.fieldKey));

  const removedKeys = existingLinks
    .map((link) => link.fieldKey)
    .filter((key) => !incomingKeys.has(key));
  if (removedKeys.length > 0) {
    await tx.submissionLink.deleteMany({
      where: { submissionId, fieldKey: { in: removedKeys } },
    });
  }

  const saved: SubmissionLinkRow[] = [];
  for (const incoming of incomingLinks) {
    const existing = existingByKey.get(incoming.fieldKey);
    if (existing !== undefined && existing.url === incoming.url) {
      saved.push(existing);
      continue;
    }

    if (existing !== undefined) {
      const updated = await tx.submissionLink.update({
        where: { id: existing.id },
        data: {
          url: incoming.url,
          host: incoming.host,
          checkStatus: "PENDING",
          failureReason: null,
          checkedAt: null,
          recheckedBeforeJudgingAt: null,
        },
        select: SUBMISSION_LINK_SELECT,
      });
      saved.push(updated);
    } else {
      const created = await tx.submissionLink.create({
        data: {
          submissionId,
          fieldKey: incoming.fieldKey,
          url: incoming.url,
          host: incoming.host,
          checkStatus: "PENDING",
        },
        select: SUBMISSION_LINK_SELECT,
      });
      saved.push(created);
    }
  }

  return saved.sort((a, b) => a.fieldKey.localeCompare(b.fieldKey));
}

async function buildSubmissionDetailResponse(
  db: DbClient,
  submission: SubmissionDetailRow,
  lockStore: SubmissionFieldLockStore,
  now: Date,
  correlationId: string,
) {
  const [currentVersionContent, fieldLocks] = await Promise.all([
    submission.currentVersionNo > 0
      ? findVersionContent(db, submission.id, submission.currentVersionNo)
      : Promise.resolve(null),
    listFieldLocksSafely(lockStore, submission.id, now, correlationId),
  ]);

  const draftPayload = extractDraftPayloadFromVersionContent(currentVersionContent);
  const officialCheck = officialLinkCheckSchema.safeParse(submission.officialLinkCheck);
  const linkFixLinks =
    submission.status === "LINK_FIX_REQUIRED" &&
    submission.linkFixDeadline &&
    isLinkFixWindowOpen(submission.linkFixDeadline, now) &&
    officialCheck.success &&
    officialCheck.data.version === submission.submittedVersionNo
      ? officialCheck.data.links.filter(({ checkStatus }) => checkStatus !== "PUBLIC_OK")
      : undefined;

  return {
    submissionId: submission.id,
    status: submission.status as SubmissionStatus,
    fields: draftPayload.fields,
    links: submission.links.map(serializeSubmissionLink),
    files: submission.files.map(serializeSubmissionFile),
    currentVersion: submission.currentVersionNo,
    submittedVersion: submission.submittedVersionNo,
    submittedAt: submission.submittedAt?.toISOString() ?? null,
    deadlineAt: submission.round.submissionDeadline.toISOString(),
    linkFixDeadline: submission.linkFixDeadline?.toISOString() ?? null,
    linkFixLinks,
    fieldLocks,
  };
}

function serializeSubmissionLink(link: SubmissionLinkRow) {
  return {
    id: link.id,
    fieldKey: link.fieldKey,
    url: link.url,
    host: link.host,
    checkStatus: link.checkStatus,
    failureReason: link.failureReason,
    checkedAt: link.checkedAt?.toISOString() ?? null,
  };
}

function serializeSubmissionFile(file: SubmissionFileRow) {
  return {
    id: file.id,
    originalName: file.originalName,
    mimeType: file.mimeType,
    sizeBytes: Number(file.sizeBytes),
    scanStatus: file.scanStatus,
    uploadedById: file.uploadedById,
    createdAt: file.createdAt.toISOString(),
  };
}

function assertNoForeignFieldLock(
  activeLocks: readonly ActiveFieldLock[],
  modifiedKeys: readonly string[],
  callerUserId: string,
): void {
  if (modifiedKeys.length === 0 || activeLocks.length === 0) return;
  const locksByField = new Map(activeLocks.map((lock) => [lock.fieldKey, lock]));
  for (const key of modifiedKeys) {
    const lock = locksByField.get(key);
    if (lock !== undefined && lock.lockedByUserId !== callerUserId) {
      throw new ApiError("FIELD_LOCKED", {
        details: {
          fieldKey: lock.fieldKey,
          lockedBy: lock.lockedBy,
          lockedByUserId: lock.lockedByUserId,
          expiresAt: lock.expiresAt,
        },
      });
    }
  }
}

async function listFieldLocksStrictly(
  lockStore: SubmissionFieldLockStore,
  submissionId: string,
  now: Date,
): Promise<readonly ActiveFieldLock[]> {
  try {
    return await lockStore.listActive(submissionId, now);
  } catch (error) {
    throw new ApiError("SERVICE_NOT_READY", {
      message: "Dịch vụ khóa trường trên Redis tạm thời không khả dụng.",
      hint: "Thử lại sau khi kết nối Redis ổn định.",
      cause: error,
    });
  }
}

async function listFieldLocksSafely(
  lockStore: SubmissionFieldLockStore,
  submissionId: string,
  now: Date,
  correlationId: string,
): Promise<readonly ActiveFieldLock[]> {
  try {
    return await lockStore.listActive(submissionId, now);
  } catch (error) {
    logDiagnostic("Không đọc được khóa trường từ Redis; tiếp tục với danh sách rỗng", {
      correlationId,
      refs: { submission: submissionId },
      error,
    });
    return [];
  }
}

async function notifySafely<T>(
  callback: ((event: T) => Promise<void> | void) | undefined,
  event: T,
  correlationId: string,
): Promise<void> {
  if (callback === undefined) return;
  try {
    await callback(event);
  } catch (error) {
    logDiagnostic("Không phát được hook đồng bộ soạn thảo bài nộp", { correlationId, error });
  }
}

/** Chặn bơm phình bảng `submission_versions` qua `MANUAL` hoặc `LOCAL_RECOVERY` mà không xóa bản đã lưu. */
async function assertVersionCap(
  tx: Prisma.TransactionClient,
  submissionId: string,
  source: "MANUAL" | "LOCAL_RECOVERY",
  cap: number,
  message: string,
  hint: string,
): Promise<void> {
  const count = await tx.submissionVersion.count({ where: { submissionId, source } });
  if (count >= cap) {
    throw new ApiError("VERSION_LIMIT_REACHED", {
      message,
      hint: "Giữ bản cục bộ. " + hint,
      details: { source, cap },
    });
  }
}

/**
 * Giữ {@link AUTOSAVE_VERSION_CAP} bản AUTOSAVE mới nhất của bài nộp, xóa bản AUTOSAVE cũ hơn trong cùng
 * giao dịch lưu (M-3 của T-112). Chỉ đụng tới AUTOSAVE: các nguồn khác giữ nguyên để không mất bản chính
 * thức, bản sửa liên kết hay bản xung đột (QT7, D14).
 */
async function pruneOldAutosaves(
  tx: Prisma.TransactionClient,
  submissionId: string,
): Promise<void> {
  const [oldestKept] = await tx.submissionVersion.findMany({
    where: { submissionId, source: "AUTOSAVE" },
    orderBy: { versionNo: "desc" },
    skip: AUTOSAVE_VERSION_CAP - 1,
    take: 1,
    select: { versionNo: true },
  });
  if (oldestKept === undefined) return;
  await tx.submissionVersion.deleteMany({
    where: { submissionId, source: "AUTOSAVE", versionNo: { lt: oldestKept.versionNo } },
  });
}
