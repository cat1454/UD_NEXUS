"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { EXTENSION_REASON_MAX_LENGTH, EXTENSION_REASON_MIN_LENGTH } from "@ud-nexus/core";

import { actionStyles } from "@/components/ui/action-styles";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ActionError, transientWaitSeconds } from "@/components/ui/action-error";
import { ErrorAlert } from "@/components/ui/error-alert";
import { LoadingSkeleton, NotFoundState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { TextField } from "@/components/ui/text-field";
import { BackupLeadNotice } from "@/components/organizer/backup-lead-notice";
import { CompetitionSectionLinks } from "@/components/organizer/competition-section-links";
import { DropScheduleCard } from "@/components/organizer/drop-schedule-card";
import { OrganizerBreadcrumb } from "@/components/organizer/organizer-breadcrumb";
import { RoundExtension } from "@/components/organizer/round-extension";
import {
  archiveOrganizerCompetition,
  deleteOrganizerBanner,
  deleteOrganizerCompetition,
  deleteOrganizerRound,
  extendOrganizerRound,
  getOrganizerCompetition,
  getPublicCompetitionExtensionState,
  OrganizerApiError,
  publishOrganizerCompetition,
  updateDropSchedule,
  updateOrganizerCompetition,
  updateOrganizerRoundStatus,
  uploadOrganizerBanner,
  uploadOrganizerRules,
  type OrganizerApiErrorBody,
  type OrganizerCompetitionDetail,
} from "@/lib/organizer/workspace-api";
import { PhotoInputError } from "@/lib/uploads/shrink-photo";
import { CONTACT_EMAIL_MAX_LENGTH } from "@/lib/organizer/competitions/input-fields";
import {
  CONTACT_EMAIL_HINT,
  DEFAULT_PRIZE_STRUCTURE_TEMPLATE,
} from "@/lib/organizer/competitions/schema";
import {
  formatOrganizerDate,
  mergeExtensionCounts,
  ROUND_ACTION_LABELS,
  nextRoundStatus,
  roundActionBlockedReason,
  rulesFileText,
} from "@/lib/organizer/workspace-model";
import { formatRoundLabel } from "@/lib/rounds/round-label";
import { AppearanceCard } from "./appearance-card";

type Action = "publish" | "archive" | "delete" | "round" | "delete-round" | null;

const CLOCK_REFRESH_MS = 30_000;

function errorBody(error: unknown): OrganizerApiErrorBody {
  if (error instanceof OrganizerApiError) return error.body;
  if (error instanceof PhotoInputError) {
    return { statusCode: 0, errorCode: "INVALID_PHOTO", message: error.message, hint: "" };
  }
  return {
    statusCode: 0,
    errorCode: "UNKNOWN_ERROR",
    message: "Không thể hoàn thành thao tác.",
    hint: "Tải lại trang rồi thử lại.",
  };
}

function errorText(body: OrganizerApiErrorBody) {
  if (body.errorCode === "RESOURCE_IN_USE") return `${body.message}`;
  if (body.errorCode === "MIN_JUDGES_REQUIRED")
    return `${body.message} Cần đủ giám khảo hợp lệ trước khi chuyển vòng sang chấm.`;
  return body.message;
}

export function CompetitionAdminWorkspace({
  competitionId,
  canLead,
  needsBackupLead,
}: {
  readonly competitionId: string;
  /** Chủ trì cuộc thi hoặc Chủ trì đơn vị; Cộng tác viên không phát hành, lưu trữ hay xóa. */
  readonly canLead: boolean;
  readonly needsBackupLead: boolean;
}) {
  const router = useRouter();
  const [competition, setCompetition] = useState<OrganizerCompetitionDetail | null>(null);
  const [pageError, setPageError] = useState<OrganizerApiErrorBody | null>(null);
  const [actionError, setActionError] = useState<OrganizerApiErrorBody | null>(null);
  const actionErrorRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isRemovingBanner, setIsRemovingBanner] = useState(false);
  const [action, setAction] = useState<Action>(null);
  const [targetRoundId, setTargetRoundId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [field, setField] = useState("");
  const [teamSizeMin, setTeamSizeMin] = useState("1");
  const [teamSizeMax, setTeamSizeMax] = useState("5");
  const [minUniversities, setMinUniversities] = useState("1");
  const [contactEmail, setContactEmail] = useState("");
  const [prizeStructure, setPrizeStructure] = useState("");
  const [eligibilitySummary, setEligibilitySummary] = useState("");
  const [success, setSuccess] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedBannerFile, setSelectedBannerFile] = useState<File | null>(null);
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState<string | null>(null);
  const [bannerRevision, setBannerRevision] = useState(0);
  const [bannerObjectUrl, setBannerObjectUrl] = useState<string | null>(null);
  const [extensionReason, setExtensionReason] = useState<Record<string, string>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Nút chuyển vòng tự mở khi tới giờ, không cần tải lại trang.
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), CLOCK_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (bannerObjectUrl !== null) URL.revokeObjectURL(bannerObjectUrl);
    };
  }, [bannerObjectUrl]);

  function selectBannerFile(file: File | null) {
    if (bannerObjectUrl !== null) URL.revokeObjectURL(bannerObjectUrl);
    if (file === null) {
      setSelectedBannerFile(null);
      setBannerObjectUrl(null);
      setBannerPreviewUrl(null);
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    setSelectedBannerFile(file);
    setBannerObjectUrl(nextUrl);
    setBannerPreviewUrl(nextUrl);
  }

  const load = useCallback(async () => {
    setLoading(true);
    setPageError(null);
    try {
      const detail = await getOrganizerCompetition(competitionId);
      let merged = detail;
      try {
        const publicState = await getPublicCompetitionExtensionState(detail.slug);
        merged = mergeExtensionCounts(detail, publicState);
      } catch {
        // API-17 is only used to show whether the one-time extension was consumed.
        // On an unavailable response, suppress extension actions rather than guess.
        merged = {
          ...detail,
          rounds: detail.rounds.map((round) => ({ ...round, extensionCount: undefined })),
        };
      }
      setCompetition(merged);
      setTitle(merged.title);
      setField(merged.field ?? "");
      setTeamSizeMin(String(merged.teamSizeMin));
      setTeamSizeMax(String(merged.teamSizeMax));
      setMinUniversities(String(merged.minUniversities));
      setContactEmail(merged.contactEmail ?? "");
      setPrizeStructure(merged.prizeStructure ?? "");
      setEligibilitySummary(merged.eligibilitySummary ?? "");
    } catch (error) {
      setPageError(errorBody(error));
    } finally {
      setLoading(false);
    }
  }, [competitionId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  // Nút thao tác nằm ở cuối trang, thông báo lỗi ở đầu trang: đưa lỗi vào tầm nhìn.
  useEffect(() => {
    if (actionError !== null && transientWaitSeconds(actionError) === null)
      actionErrorRef.current?.scrollIntoView({ block: "center" });
  }, [actionError]);

  async function runAction(
    operation: () => Promise<unknown>,
    message: string,
    afterSuccess: () => void | Promise<void> = load,
  ): Promise<boolean> {
    setSaving(true);
    setActionError(null);
    setSuccess("");
    try {
      await operation();
      setSuccess(message);
      setAction(null);
      setTargetRoundId(null);
      if (message === "Đã xóa bản nháp.") {
        router.push("/organizer");
        return true;
      }
      await afterSuccess();
      return true;
    } catch (error) {
      const body = errorBody(error);
      setActionError({ ...body, message: errorText(body) });
      // Đóng hộp xác nhận: thông báo lỗi nằm ngoài hộp nên sẽ bị che nếu hộp còn mở.
      setAction(null);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function saveCompetition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const minimum = Number(teamSizeMin);
    const maximum = Number(teamSizeMax);
    const universityMinimum = Number(minUniversities);
    if (
      !Number.isInteger(minimum) ||
      !Number.isInteger(maximum) ||
      !Number.isInteger(universityMinimum)
    ) {
      setActionError({
        statusCode: 400,
        errorCode: "INVALID_INPUT",
        message: "Quy mô đội phải là số nguyên.",
        hint: "Kiểm tra lại các trường quy mô đội.",
      });
      return;
    }
    await runAction(
      () =>
        updateOrganizerCompetition(competitionId, {
          title: title.trim(),
          field: field.trim() || null,
          teamSizeMin: minimum,
          teamSizeMax: maximum,
          minUniversities: universityMinimum,
          contactEmail: contactEmail.trim() || null,
          prizeStructure: prizeStructure.trim() || null,
          eligibilitySummary: eligibilitySummary.trim() || null,
        }),
      "Đã lưu thông tin cuộc thi.",
    );
  }

  async function uploadRules(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFile) return;
    if (
      await runAction(() => uploadOrganizerRules(competitionId, selectedFile), "Đã tải thể lệ lên.")
    ) {
      setSelectedFile(null);
    }
  }

  // Banner actions must not reload the separate form and overwrite unsaved edits.
  function updateBannerState(uploaded: boolean) {
    setCompetition((current) =>
      current?.id === competitionId ? { ...current, bannerUploaded: uploaded } : current,
    );
    selectBannerFile(null);
    setBannerRevision((rev) => rev + 1);
  }

  async function uploadBanner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedBannerFile) return;
    await runAction(
      () => uploadOrganizerBanner(competitionId, selectedBannerFile),
      "Đã cập nhật ảnh bìa cuộc thi.",
      () => updateBannerState(true),
    );
  }

  async function removeBanner() {
    setIsRemovingBanner(false);
    await runAction(
      () => deleteOrganizerBanner(competitionId),
      "Đã gỡ ảnh bìa cuộc thi.",
      () => updateBannerState(false),
    );
  }

  async function extendRound(roundId: string) {
    const reason = extensionReason[roundId]?.trim() ?? "";
    if (
      reason.length < EXTENSION_REASON_MIN_LENGTH ||
      reason.length > EXTENSION_REASON_MAX_LENGTH
    ) {
      setActionError({
        statusCode: 400,
        errorCode: "INVALID_INPUT",
        message: `Lý do gia hạn cần từ ${EXTENSION_REASON_MIN_LENGTH} đến ${EXTENSION_REASON_MAX_LENGTH} ký tự.`,
        hint: "Nêu ngắn gọn lý do và thông tin cần thiết.",
      });
      return;
    }
    if (await runAction(() => extendOrganizerRound(roundId, reason), "Đã gia hạn thêm 24 giờ.")) {
      setExtensionReason((current) => ({ ...current, [roundId]: "" }));
    }
  }

  if (loading)
    return <LoadingSkeleton variant="lines" count={6} label="Đang tải quản trị cuộc thi" />;
  if (pageError)
    return (
      <ErrorAlert
        title="Không tải được cuộc thi"
        message={errorText(pageError)}
        hint={pageError.hint}
        correlationId={pageError.correlationId}
        onRetry={() => void load()}
      />
    );
  if (!competition) return <NotFoundState backHref="/organizer" />;

  const activeRound = competition.rounds.find((round) => round.id === targetRoundId);
  const nextStatus = nextRoundStatus(activeRound?.status ?? "");
  const nextRoundAction = nextStatus === undefined ? undefined : ROUND_ACTION_LABELS[nextStatus];
  const actionTitle =
    action === "publish"
      ? "Phát hành cuộc thi"
      : action === "archive"
        ? "Lưu trữ cuộc thi"
        : action === "delete"
          ? "Xóa bản nháp"
          : action === "delete-round"
            ? "Xóa vòng thi"
            : (nextRoundAction ?? "Chuyển trạng thái vòng");
  const actionDescription =
    action === "publish"
      ? "Cuộc thi sẽ chuyển sang trạng thái đã phát hành. Hãy kiểm tra thể lệ, vòng thi và tiêu chí trước khi xác nhận."
      : action === "archive"
        ? "Lưu trữ rồi thì không chuyển lại được. Trang cuộc thi, kết quả, đội và bài nộp vẫn giữ nguyên. Cần kết thúc hoặc hoãn mọi Phiên ghép đội trước."
        : action === "delete"
          ? "Xóa bản nháp không hoàn tác được. Không xóa được nếu đã có dữ liệu liên quan, như đội hoặc bài nộp."
          : action === "delete-round"
            ? "Chỉ xóa được vòng chưa có dữ liệu liên quan, như bài nộp hoặc phân công chấm."
            : `Áp dụng cho ${activeRound ? formatRoundLabel(activeRound.seq, activeRound.name) : "vòng này"}. Vòng không quay lại trạng thái trước được.`;

  async function confirmAction() {
    if (action === "publish")
      await runAction(() => publishOrganizerCompetition(competitionId), "Đã phát hành cuộc thi.");
    if (action === "archive")
      await runAction(() => archiveOrganizerCompetition(competitionId), "Đã lưu trữ cuộc thi.");
    if (action === "delete")
      await runAction(() => deleteOrganizerCompetition(competitionId), "Đã xóa bản nháp.");
    if (action === "round" && activeRound) {
      const next = nextRoundStatus(activeRound.status);
      if (next)
        await runAction(
          () => updateOrganizerRoundStatus(activeRound.id, next),
          `Vòng ${activeRound.seq} đã chuyển trạng thái.`,
        );
    }
    if (action === "delete-round" && activeRound) {
      await runAction(
        () => deleteOrganizerRound(activeRound.id),
        `Đã xóa vòng ${activeRound.seq}.`,
      );
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <header className="flex flex-col gap-3">
        <div>
          <OrganizerBreadcrumb current="Quản trị cuộc thi" />
          <h1 className="mt-1 text-2xl font-semibold text-text">{competition.title}</h1>
          <p className="mt-1 break-all text-sm text-muted">{competition.slug}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={competition.status} />
          <CompetitionSectionLinks competitionId={competitionId} />
        </div>
      </header>

      {needsBackupLead && (
        <BackupLeadNotice>
          {" "}
          <Link
            className="font-medium underline underline-offset-4"
            href={`/organizer/competitions/${competitionId}/organizers`}
          >
            Thêm Chủ trì
          </Link>
        </BackupLeadNotice>
      )}
      {success && (
        <p
          role="status"
          className="rounded-md border border-success bg-success-subtle p-3 text-text"
        >
          {success}
        </p>
      )}
      {actionError && (
        <div ref={actionErrorRef} className="empty:hidden">
          <ActionError error={actionError} title="Thao tác chưa thành công" />
        </div>
      )}

      <Card
        title="Thông tin cuộc thi"
        headingLevel={2}
        description={
          competition.status === "DRAFT"
            ? "Phát hành xong thì không sửa được phần này nữa."
            : "Cuộc thi đã phát hành nên phần này chỉ để xem."
        }
      >
        {competition.status === "DRAFT" ? (
          <form
            className="grid gap-4 md:grid-cols-2"
            onSubmit={(event) => {
              void saveCompetition(event);
            }}
          >
            <div className="md:col-span-2">
              <TextField
                label="Tên cuộc thi"
                maxLength={255}
                required
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
            <TextField
              label="Lĩnh vực"
              maxLength={50}
              value={field}
              onChange={(event) => setField(event.target.value)}
            />
            <TextField
              label="Email liên hệ"
              type="email"
              maxLength={CONTACT_EMAIL_MAX_LENGTH}
              hint={CONTACT_EMAIL_HINT}
              value={contactEmail}
              onChange={(event) => setContactEmail(event.target.value)}
            />
            <TextField
              label="Số thành viên tối thiểu"
              type="number"
              min={1}
              max={32767}
              required
              value={teamSizeMin}
              onChange={(event) => setTeamSizeMin(event.target.value)}
            />
            <TextField
              label="Số thành viên tối đa"
              type="number"
              min={1}
              max={32767}
              required
              value={teamSizeMax}
              onChange={(event) => setTeamSizeMax(event.target.value)}
            />
            <div className="flex flex-col gap-2">
              <label className="flex min-h-touch items-center gap-2 text-sm font-medium text-text">
                <input
                  type="checkbox"
                  checked={Number(minUniversities) >= 2}
                  onChange={(event) => {
                    if (event.target.checked) {
                      setMinUniversities(Number(minUniversities) >= 2 ? minUniversities : "2");
                    } else {
                      setMinUniversities("1");
                    }
                  }}
                  className="size-4 accent-primary"
                />
                <span>Bắt buộc liên trường Đại học Đà Nẵng</span>
              </label>
              {Number(minUniversities) >= 2 ? (
                <TextField
                  label="Số trường tối thiểu"
                  type="number"
                  min={2}
                  max={32767}
                  required
                  value={minUniversities}
                  onChange={(event) => setMinUniversities(event.target.value)}
                />
              ) : (
                <p className="text-xs text-muted">
                  Không bắt buộc liên trường (chấp nhận cả đội cùng trường).
                </p>
              )}
            </div>
            <div className="flex flex-col gap-1.5 md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="edit-prize-structure" className="text-sm font-medium text-text">
                  Cơ cấu giải thưởng
                </label>
                <button
                  type="button"
                  onClick={() => setPrizeStructure(DEFAULT_PRIZE_STRUCTURE_TEMPLATE)}
                  className="min-h-target text-sm font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
                >
                  Chèn mẫu giải thưởng
                </button>
              </div>
              <textarea
                id="edit-prize-structure"
                rows={5}
                maxLength={4000}
                value={prizeStructure}
                onChange={(event) => setPrizeStructure(event.target.value)}
                placeholder={DEFAULT_PRIZE_STRUCTURE_TEMPLATE}
                className="w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base text-text focus:border-primary focus:outline-2 focus:outline-offset-2 focus:outline-focus"
              />
            </div>
            <div className="flex flex-col gap-1.5 md:col-span-2">
              <label htmlFor="edit-eligibility-summary" className="text-sm font-medium text-text">
                Yêu cầu &amp; Điều kiện cuộc thi
              </label>
              <textarea
                id="edit-eligibility-summary"
                rows={4}
                maxLength={4000}
                value={eligibilitySummary}
                onChange={(event) => setEligibilitySummary(event.target.value)}
                placeholder="Mỗi dòng là một yêu cầu trong danh sách trên trang cuộc thi."
                className="w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base text-text focus:border-primary focus:outline-2 focus:outline-offset-2 focus:outline-focus"
              />
            </div>
            <div className="flex flex-wrap items-end gap-2 md:col-span-2">
              <Button type="submit" loading={saving}>
                Lưu thông tin
              </Button>
            </div>
          </form>
        ) : null}
      </Card>

      {(competition.status === "DRAFT" || competition.status === "PUBLISHED") && (
        <DropScheduleCard
          competition={competition}
          nowMs={nowMs}
          saving={saving}
          onSave={(body) =>
            runAction(() => updateDropSchedule(competitionId, body), "Đã lưu lịch Phiên ghép đội.")
          }
        />
      )}

      <AppearanceCard
        competition={competition}
        saving={saving}
        run={(operation, message) => runAction(operation, message, () => undefined)}
        onChange={(appearance) =>
          setCompetition((current) => (current === null ? current : { ...current, appearance }))
        }
      />

      <Card
        title="Ảnh bìa cuộc thi (Banner)"
        headingLevel={2}
        description="Hiển thị ở đầu trang Chi tiết cuộc thi. Nhận PNG, JPEG hoặc WebP tối đa 5 MB (tỉ lệ ngang 16:5)."
      >
        {(bannerPreviewUrl !== null || competition.bannerUploaded) && (
          <div className="mb-4 overflow-hidden rounded-xl border border-border bg-surface-sunken">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={
                bannerPreviewUrl ??
                `/api/v1/competitions/${encodeURIComponent(competition.slug)}/banner?v=${bannerRevision}`
              }
              alt={`Ảnh bìa ${competition.title}`}
              className="h-44 w-full object-cover sm:h-52"
            />
          </div>
        )}
        {competition.status === "DRAFT" || competition.status === "PUBLISHED" ? (
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(event) => {
              void uploadBanner(event);
            }}
          >
            <label className="flex flex-1 flex-col gap-1.5 text-sm font-medium text-text">
              Chọn ảnh bìa
              <input
                key={bannerRevision}
                className="min-h-touch w-full rounded-md border border-border-control bg-surface p-2 text-base"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => selectBannerFile(event.target.files?.[0] ?? null)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                loading={saving}
                disabledReason={!selectedBannerFile ? "Chọn ảnh bìa trước khi tải lên." : undefined}
              >
                Tải ảnh bìa
              </Button>
              {competition.bannerUploaded && (
                <Button
                  variant="secondary"
                  disabledReason={saving ? "Đang xử lý" : undefined}
                  onClick={() => setIsRemovingBanner(true)}
                  className="text-danger"
                >
                  Xóa ảnh bìa
                </Button>
              )}
            </div>
          </form>
        ) : (
          <p className="text-muted">Không thể thay ảnh bìa ở trạng thái hiện tại của cuộc thi.</p>
        )}
      </Card>

      <Card title="Thể lệ PDF" headingLevel={2} description={rulesFileText(competition)}>
        {competition.status === "DRAFT" ? (
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(event) => {
              void uploadRules(event);
            }}
          >
            <label className="flex flex-1 flex-col gap-1.5 text-sm font-medium text-text">
              Chọn tệp PDF
              <input
                className="min-h-touch w-full rounded-md border border-border-control bg-surface p-2 text-base"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
              />
            </label>
            <Button
              type="submit"
              loading={saving}
              disabledReason={!selectedFile ? "Chọn tệp PDF trước khi tải lên." : undefined}
            >
              Tải thể lệ
            </Button>
          </form>
        ) : (
          <p className="text-muted">Không tải lên hoặc thay thể lệ được sau khi phát hành.</p>
        )}
      </Card>

      <section aria-labelledby="rounds-heading" className="flex flex-col gap-4">
        <div>
          <h2 id="rounds-heading" className="text-xl font-semibold">
            Quản trị vòng thi
          </h2>
          <p className="mt-1 text-sm text-muted">
            Mỗi vòng đi lần lượt: mở nhận bài, đóng nhận bài, chấm điểm, kết thúc.
          </p>
        </div>
        {competition.rounds.length === 0 ? (
          <p className="rounded-md border border-border p-4">Chưa cấu hình vòng thi.</p>
        ) : (
          competition.rounds.map((round) => {
            const next = nextRoundStatus(round.status);
            return (
              <Card
                key={round.id}
                title={formatRoundLabel(round.seq, round.name)}
                headingLevel={3}
                description={`Mở: ${formatOrganizerDate(round.opensAt)} · Hạn nộp: ${formatOrganizerDate(round.deadlineAt)} · Hạn chấm: ${formatOrganizerDate(round.judgingDeadlineAt)}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={round.status} />
                  {next && (
                    <Button
                      variant="secondary"
                      loading={saving}
                      disabledReason={roundActionBlockedReason(competition, round, nowMs)}
                      onClick={() => {
                        setTargetRoundId(round.id);
                        setAction("round");
                      }}
                    >
                      {ROUND_ACTION_LABELS[next]}
                    </Button>
                  )}
                  {(round.status === "JUDGING" || round.status === "DONE") && (
                    <Link
                      className={actionStyles("secondary")}
                      href={`/organizer/competitions/${competitionId}/results?roundId=${round.id}`}
                    >
                      Kết quả vòng
                    </Link>
                  )}
                  {round.status === "UPCOMING" && (
                    <Button
                      variant="danger"
                      loading={saving}
                      onClick={() => {
                        setTargetRoundId(round.id);
                        setAction("delete-round");
                      }}
                    >
                      Xóa vòng
                    </Button>
                  )}
                </div>
                {round.status === "CLOSED" && (
                  <RoundExtension
                    extensionCount={round.extensionCount}
                    reason={extensionReason[round.id] ?? ""}
                    saving={saving}
                    onReasonChange={(reason) =>
                      setExtensionReason((current) => ({ ...current, [round.id]: reason }))
                    }
                    onExtend={() => void extendRound(round.id)}
                  />
                )}
              </Card>
            );
          })
        )}
      </section>

      {canLead && (
        <Card
          title="Thao tác cuộc thi"
          headingLevel={2}
          description="Chỉ Chủ trì cuộc thi hoặc Chủ trì đơn vị phát hành, xóa hoặc lưu trữ được cuộc thi."
        >
          <div className="flex flex-wrap gap-2">
            {competition.status === "DRAFT" && (
              <>
                <Button onClick={() => setAction("publish")}>Phát hành</Button>
                <Button variant="danger" onClick={() => setAction("delete")}>
                  Xóa bản nháp
                </Button>
              </>
            )}
            {competition.status === "RESULTS_PUBLISHED" && (
              <Button variant="secondary" onClick={() => setAction("archive")}>
                Lưu trữ
              </Button>
            )}
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={isRemovingBanner}
        onClose={() => setIsRemovingBanner(false)}
        onConfirm={() => void removeBanner()}
        title="Xóa ảnh bìa?"
        description="Trang cuộc thi sẽ không còn ảnh bìa này. Muốn dùng lại, bạn phải tải ảnh lên lần nữa."
        confirmLabel="Xóa ảnh bìa"
        irreversible
      />
      <ConfirmDialog
        open={action !== null}
        onClose={() => {
          if (!saving) {
            setAction(null);
            setTargetRoundId(null);
          }
        }}
        onConfirm={() => void confirmAction()}
        title={actionTitle}
        description={actionDescription}
        confirmLabel={
          action === "publish"
            ? "Phát hành cuộc thi"
            : action === "archive"
              ? "Lưu trữ cuộc thi"
              : action === "delete"
                ? "Xóa bản nháp"
                : action === "delete-round"
                  ? "Xóa vòng thi"
                  : (nextRoundAction ?? "Chuyển trạng thái vòng")
        }
        cancelLabel="Quay lại"
        irreversible={
          action === "publish" ||
          action === "archive" ||
          action === "delete" ||
          action === "delete-round"
        }
        confirmVariant={action === "delete" || action === "delete-round" ? "danger" : "primary"}
        loading={saving}
      />
    </div>
  );
}
