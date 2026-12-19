"use client";
import { useEffect, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui";
import { summarySchema, SESSION_API_PATH, CSRF_HEADER, OUTCOME_LABELS } from "./publishing-logic";

const schema = summarySchema.extend({
  candidates: z.array(z.object({ id: z.string(), name: z.string() })),
  history: z.array(
    z.object({
      action: z.string(),
      at: z.string(),
      reason: z.string().nullable(),
      actorId: z.string().nullable(),
    }),
  ),
  rows: z.array(
    z.object({
      teamId: z.string(),
      name: z.string(),
      rank: z.number().nullable(),
      score: z.number().nullable(),
      outcome: z.enum(["ELIMINATED", "ADVANCED", "AWARDED"]),
      awardTitle: z.string().nullable(),
      tieBreakNote: z.string().nullable(),
      publicSummary: z.string().nullable(),
      councilComment: z.string().nullable(),
    }),
  ),
});
const labels: Record<string, string> = {
  DRAFT: "Dự thảo",
  PENDING_APPROVAL: "Chờ Trưởng BGK",
  RETURNED: "Cần chỉnh sửa",
  APPROVED: "Đã xác nhận",
  COUNCIL_DRAFT_SAVED: "Lưu dự thảo",
  COUNCIL_ASSIGN: "Chỉ định Trưởng BGK",
  COUNCIL_SUBMIT: "Trình duyệt",
  COUNCIL_RETURN: "Trả lại",
  COUNCIL_WITHDRAW: "Thu hồi",
  COUNCIL_APPROVE: "Xác nhận",
};
const field = "block mt-1 min-h-11 w-full rounded-lg border border-current p-2";
export function CouncilPanel({
  roundId,
  review = false,
  dirty = false,
  version,
  locked = false,
}: {
  roundId: string;
  review?: boolean;
  dirty?: boolean;
  version?: number;
  locked?: boolean;
}) {
  const url = "/api/v1/rounds/" + encodeURIComponent(roundId) + "/council";
  const [data, setData] = useState<z.infer<typeof schema> | null>(null);
  const [choice, setChoice] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const result = schema.parse(await r.json());
        if (!controller.signal.aborted) {
          setData(result);
          setChoice(result.chairId ?? "");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Không thể đọc dự thảo. Kiểm tra quyền và tải lại trang.");
      });
    return () => controller.abort();
  }, [url, version]);
  async function act(action: string) {
    if (!data || busy) return;
    setBusy(true);
    setError("");
    try {
      const session = await fetch(SESSION_API_PATH, { cache: "no-store" });
      const { csrfToken } = z.object({ csrfToken: z.string() }).parse(await session.json());
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", [CSRF_HEADER]: csrfToken },
        body: JSON.stringify({
          action,
          version: data.version,
          ...(action === "ASSIGN" ? { chairId: choice } : action === "RETURN" ? { reason } : {}),
        }),
      });
      if (!response.ok) {
        const problem = (await response.json()) as { hint?: string; message?: string };
        setError(problem.hint ?? problem.message ?? "Thao tác thất bại. Vui lòng tải lại.");
        return;
      }
      if (review)
        setDone(
          action === "RETURN"
            ? "Đã trả lại dự thảo cho BTC."
            : "Đã xác nhận kết quả. BTC có thể công bố.",
        );
      else window.location.reload();
    } catch {
      setError("Chưa xác định được trạng thái. Tải lại trang trước khi thử lại.");
    } finally {
      setBusy(false);
    }
  }
  if (done) return <p role="status">{done}</p>;
  if (!data) return <p role="status">{error || "Đang tải thông tin xét duyệt…"}</p>;
  const pending = data.state === "PENDING_APPROVAL";
  const mismatch = version !== undefined && version !== data.version;
  return (
    <section className="my-6 space-y-3 rounded-xl border p-5" aria-label="Xét duyệt Hội đồng">
      <h2 className="text-xl">
        Hội đồng · {labels[data.state]} · Phiên bản {data.version}
      </h2>
      {data.returnReason && <p>Yêu cầu chỉnh sửa: {data.returnReason}</p>}
      {data.state === "APPROVED" && !data.valid && (
        <p role="alert">
          Xác nhận không còn hiệu lực. Kiểm tra điểm và Trưởng BGK, sau đó trình lại.
        </p>
      )}
      {mismatch && <p role="alert">Dự thảo đã thay đổi. Vui lòng tải lại.</p>}
      {error && <p role="alert">{error}</p>}
      {review ? (
        <>
          <p>{data.final ? "Vòng cuối · Xét giải" : "Vòng trung gian · Xét đi tiếp"}</p>
          {data.rows.map((row) => (
            <article className="border-t py-3" key={row.teamId}>
              <h3 className="font-semibold">
                #{row.rank} · {row.name} · {row.score} điểm ·{" "}
                {row.awardTitle ?? OUTCOME_LABELS[row.outcome]}
              </h3>
              {row.tieBreakNote && <p>Phá hòa: {row.tieBreakNote}</p>}
              <p>Nhận xét riêng: {row.councilComment || "—"}</p>
              <p>Tóm tắt công khai: {row.publicSummary || "—"}</p>
            </article>
          ))}
          {data.reason && <p>Giải trình nội bộ: {data.reason}</p>}
          {pending && (
            <>
              <label className="block">
                Lý do trả lại
                <textarea
                  className={field}
                  maxLength={1000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-3">
                <Button
                  disabledReason={
                    busy || !!reason.trim() ? "Xóa lý do trả lại để xác nhận." : undefined
                  }
                  onClick={() => void act("APPROVE")}
                >
                  Xác nhận kết quả
                </Button>
                <Button
                  disabledReason={busy || !reason.trim() ? "Nhập lý do khi trả lại." : undefined}
                  variant="secondary"
                  onClick={() => void act("RETURN")}
                >
                  Trả lại BTC
                </Button>
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <fieldset
            disabled={
              busy || locked || mismatch || dirty || !!data.scheduledAt || !!data.publishedAt
            }
            className="space-y-3"
          >
            <label className="block">
              Trưởng BGK
              <select className={field} value={choice} onChange={(e) => setChoice(e.target.value)}>
                <option value="">Chọn giám khảo đã khai báo xung đột lợi ích</option>
                {data.candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Thay Trưởng BGK sẽ hủy xác nhận hiện tại. Hệ thống kiểm tra tư cách với từng đội khi
              chỉ định.
            </p>
            <div className="flex gap-3 flex-wrap">
              <Button
                variant="secondary"
                disabledReason={
                  !choice || choice === data.chairId
                    ? "Chọn một giám khảo khác để thay đổi."
                    : undefined
                }
                onClick={() => void act("ASSIGN")}
              >
                Chỉ định Trưởng BGK
              </Button>
              {data.state === "DRAFT" && (
                <Button
                  disabledReason={
                    !data.chairId || !data.rows.length
                      ? "Cần Trưởng BGK và dự thảo đã lưu."
                      : undefined
                  }
                  onClick={() => void act("SUBMIT")}
                >
                  Trình duyệt
                </Button>
              )}
              {(pending || data.state === "APPROVED") && (
                <Button variant="secondary" onClick={() => void act("WITHDRAW")}>
                  Thu hồi để chỉnh sửa
                </Button>
              )}
            </div>
          </fieldset>
          {dirty && <p>Lưu dự thảo trước khi trình duyệt.</p>}
          <details>
            <summary className="cursor-pointer">Lịch sử xét duyệt</summary>
            {data.history.map((h, i) => (
              <p key={i}>
                {new Date(h.at).toLocaleString("vi-VN")} · {labels[h.action] ?? h.action} ·{" "}
                {h.actorId} {h.reason}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
