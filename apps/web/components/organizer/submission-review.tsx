"use client";
import { useEffect, useState } from "react";
import { Button, ErrorAlert, LoadingSkeleton, NotFoundState } from "@/components/ui";
import { SubmissionFileList } from "@/components/submissions/submission-file-list";
import { submissionFieldEntries, submissionFieldLabel } from "@/lib/submissions/workspace-model";
import { actionStyles } from "@/components/ui/action-styles";
import { JudgeScoreApiError, requestJson } from "@/lib/judging/score-workspace-api";
import type { ReviewDetail } from "@/lib/organizer/review-endpoints";

const labels = {
  PRIVATE: "Đường dẫn riêng tư",
  UNREACHABLE: "Không truy cập được",
  PUBLIC_OK: "Công khai",
  PENDING: "Chưa xác nhận",
  BLOCKED_DOMAIN: "Tên miền bị chặn",
};
function message(error: unknown) {
  return error instanceof JudgeScoreApiError
    ? [error.body.message, error.body.hint].filter(Boolean).join(" ")
    : "Không thể kết nối. Vui lòng thử lại.";
}
export function SubmissionReview({
  competitionId,
  submissionId,
}: {
  competitionId: string;
  submissionId: string;
}) {
  const base = "/api/v1/organizer/submissions/" + submissionId;
  const [version, setVersion] = useState<number>();
  const [detail, setDetail] = useState<ReviewDetail>();
  const [error, setError] = useState("");
  const [missing, setMissing] = useState(false);
  const [retry, setRetry] = useState(0);
  const [verdict, setVerdict] = useState<ReviewDetail["reviewVerdict"]>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let active = true;
    void requestJson<ReviewDetail>(base + (version ? "?version=" + version : ""), "GET")
      .then((data) => {
        if (!active) return;
        if (data.competitionId !== competitionId) {
          setMissing(true);
          return;
        }
        setDetail(data);
        if (version === undefined) {
          setNote(data.reviewNote ?? "");
          setVerdict(data.reviewVerdict);
        }
      })
      .catch((e: unknown) => {
        if (!active) return;
        if (e instanceof JudgeScoreApiError && e.body.statusCode === 404) setMissing(true);
        else setError(message(e));
      });
    return () => {
      active = false;
    };
  }, [base, competitionId, version, retry]);
  if (missing) return <NotFoundState />;
  if (!detail)
    return error ? (
      <div className="mx-auto w-full max-w-[1600px] space-y-5 px-4 py-5 md:px-6">
        <h1 className="text-2xl font-semibold">Rà soát bài dự thi</h1>
        <ErrorAlert
          title="Chưa mở được bài dự thi"
          message={error}
          onRetry={() => {
            setError("");
            setRetry((r) => r + 1);
          }}
        />
      </div>
    ) : (
      <LoadingSkeleton variant="lines" count={6} label="Đang tải bài dự thi" />
    );
  const historical = detail.version !== detail.currentVersion;
  async function submit() {
    if (!detail || historical || busy || !verdict) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await requestJson(base + "/review", "PUT", { version: detail.version, note, verdict });
      setSaved(true);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 px-4 py-5 md:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted">Ban tổ chức · {detail.teamName}</p>
          <h1 className="text-2xl font-semibold">Rà soát bài dự thi</h1>
        </div>
        <label className="grid gap-1 text-sm font-medium">
          Phiên bản đã nộp
          <select
            className="min-h-touch rounded-md border border-border-control bg-surface px-3"
            disabled={busy}
            value={detail.version}
            onChange={(e) => {
              setVersion(Number(e.target.value));
              setDetail(undefined);
              setError("");
              setSaved(false);
            }}
          >
            {detail.history.map((h) => (
              <option key={h.version} value={h.version}>
                Bản {h.version} ·{" "}
                {new Date(h.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
              </option>
            ))}
          </select>
        </label>
      </header>
      <div className="grid min-w-0 grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(390px,2fr)]">
        <section className="min-w-0 space-y-4" aria-label="Nội dung bài nộp">
          {submissionFieldEntries(detail.fields).map(([k, v]) => (
            <article className="rounded-lg border border-border bg-surface p-4" key={k}>
              <h2 className="font-semibold">{submissionFieldLabel(k)}</h2>
              <p className="mt-2 whitespace-pre-wrap break-words">{v}</p>
            </article>
          ))}
          {detail.links.map((link) => (
            <article
              className="space-y-3 rounded-lg border border-border bg-surface p-4"
              key={link.linkId}
            >
              <h2 className="font-semibold">{submissionFieldLabel(link.fieldKey)}</h2>
              <p className="break-all text-sm">{link.url}</p>
              <p
                className={link.checkStatus === "PUBLIC_OK" ? "text-muted" : "text-warning-strong"}
              >
                {labels[link.checkStatus]} {link.failureReason}
              </p>
              {link.embeddable && (
                <iframe
                  className="h-[60vh] w-full"
                  sandbox=""
                  referrerPolicy="no-referrer"
                  src={link.url}
                  title={`Xem tài liệu ${submissionFieldLabel(link.fieldKey)}`}
                />
              )}
              {link.checkStatus !== "BLOCKED_DOMAIN" &&
                link.checkStatus !== "PENDING" &&
                /^https?:\/\//i.test(link.url) && (
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={actionStyles("secondary", "sm")}
                  >
                    Mở trong cửa sổ mới
                  </a>
                )}
            </article>
          ))}
          {detail.files.length > 0 && (
            <section className="rounded-lg border border-border bg-surface p-4">
              <h2 className="font-semibold">Tệp đính kèm</h2>
              <SubmissionFileList submissionId={submissionId} files={detail.files} />
            </section>
          )}
        </section>
        <section
          className="min-w-0 space-y-4 rounded-lg border border-border bg-surface p-5"
          aria-label="Rà soát"
        >
          <h2 className="text-xl font-semibold">Kết luận rà soát</h2>
          {historical && <p role="status">Đang xem bản cũ. Chọn bản mới nhất để ghi nhận xét.</p>}
          <fieldset
            disabled={historical || busy}
            className="space-y-3"
            onChange={() => setSaved(false)}
          >
            <legend className="font-medium">Đánh giá bài nộp hiện tại</legend>
            {(["OK", "NEEDS_ATTENTION"] as const).map((value) => (
              <label key={value} className="flex min-h-touch items-center gap-3">
                <input
                  type="radio"
                  name="verdict"
                  checked={value === verdict}
                  onChange={() => setVerdict(value)}
                />
                {value === "OK" ? "Đạt yêu cầu" : "Cần lưu ý"}
              </label>
            ))}
            <label className="block font-medium">
              Nhận xét rà soát
              <textarea
                className="mt-2 min-h-40 w-full rounded-md border border-border-control bg-surface p-3"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </fieldset>
          {error && <p role="alert">{error}</p>}
          {saved && <p role="status">Đã lưu kết luận rà soát.</p>}
          <Button
            variant="primary"
            loading={busy}
            disabledReason={
              historical ? "Bản cũ chỉ đọc." : !verdict ? "Chọn kết luận trước khi lưu." : undefined
            }
            onClick={() => void submit()}
          >
            Lưu kết luận
          </Button>
        </section>
      </div>
    </div>
  );
}
