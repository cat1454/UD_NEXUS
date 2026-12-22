"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/states";
import { ErrorAlert } from "@/components/ui/error-alert";
import {
  ModerationApiError,
  createAppeal,
  deleteAliasBlock,
  formatModerationDate,
  getSessionInfo,
  listAliasBlocks,
  listMySanctions,
  type AliasBlock,
  type Sanction,
} from "@/lib/moderation/moderation-api-client";

function appealStatusLabel(status: Sanction["appealStatus"]): string {
  switch (status) {
    case "PENDING":
      return "Đang chờ xem xét";
    case "ACCEPTED":
      return "Đã chấp nhận";
    case "REJECTED":
      return "Đã từ chối";
    default:
      return "Chưa gửi";
  }
}

export function AppealsView() {
  const router = useRouter(),
    [sanctions, setSanctions] = useState<Sanction[]>([]),
    [blocks, setBlocks] = useState<AliasBlock[]>([]),
    [totalPages, setTotalPages] = useState(1),
    [page, setPage] = useState(1),
    [suspended, setSuspended] = useState(false),
    [showBlocks, setShowBlocks] = useState(false),
    [sanctionsLoaded, setSanctionsLoaded] = useState(false),
    [blocksLoaded, setBlocksLoaded] = useState(false),
    [error, setError] = useState(""),
    [loadError, setLoadError] = useState<Error | null>(null),
    [selected, setSelected] = useState<Sanction | null>(null),
    [text, setText] = useState(""),
    [appealError, setAppealError] = useState<Error | null>(null),
    [busy, setBusy] = useState(false);
  const seq = useRef(0),
    inFlight = useRef(0),
    blocksSeqRef = useRef(0),
    blocksAbortRef = useRef<AbortController | null>(null);
  const loadSanctions = useCallback(async (signal?: AbortSignal) => {
    const n = ++seq.current;
    setSanctionsLoaded(false);
    try {
      const result = await listMySanctions(signal);
      if (n === seq.current && !signal?.aborted) {
        setSanctions(result);
        setSanctionsLoaded(true);
      }
    } catch (e) {
      if (
        n === seq.current &&
        !signal?.aborted &&
        !(e instanceof DOMException && e.name === "AbortError")
      )
        setLoadError(e instanceof Error ? e : new Error("Không tải được danh sách chế tài."));
    }
  }, []);
  const loadBlocks = useCallback(async (p: number) => {
    const n = ++blocksSeqRef.current;
    setBlocksLoaded(false);
    blocksAbortRef.current?.abort();
    const controller = new AbortController();
    blocksAbortRef.current = controller;
    try {
      const result = await listAliasBlocks(p, 10, controller.signal);
      if (n !== blocksSeqRef.current) return;
      setBlocks(result.data);
      setTotalPages(result.meta.totalPages);
      if (!result.data.length && p > 1) {
        const corrected = Math.max(1, Math.min(p, result.meta.totalPages || 1));
        setPage(corrected);
        if (corrected !== p) {
          const correctedResult = await listAliasBlocks(corrected, 10, controller.signal);
          if (n !== blocksSeqRef.current) return;
          setBlocks(correctedResult.data);
          setTotalPages(correctedResult.meta.totalPages);
        }
      }
      setBlocksLoaded(true);
    } catch {
      if (n === blocksSeqRef.current && !controller.signal.aborted) {
        setLoadError(null);
        setError("Không tải được danh sách bí danh đã chặn.");
      }
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const session = await getSessionInfo();
        if (controller.signal.aborted) return;
        if (session.accountStatus === "SUSPENDED") {
          setSuspended(true);
          await loadSanctions(controller.signal);
          return;
        }
        if (session.sessionScope !== "FULL" && session.roles.system === "STUDENT") {
          router.replace("/login?returnTo=%2Fme%2Fappeals");
          return;
        }
        setShowBlocks(session.roles.system === "STUDENT");
        await Promise.all([
          loadSanctions(controller.signal),
          session.roles.system === "STUDENT" ? loadBlocks(1) : Promise.resolve(),
        ]);
      } catch (e) {
        if (e instanceof ModerationApiError && e.status === 401)
          router.replace("/login?returnTo=%2Fme%2Fappeals");
        else setLoadError(e instanceof Error ? e : new Error("Không thể tải dữ liệu tài khoản."));
      }
    })();
    return () => controller.abort();
  }, [loadBlocks, loadSanctions, router]);
  // Mỗi lần mở hoặc đóng hộp thoại đều bắt đầu lại, không mang nội dung sang chế tài khác.
  function selectSanction(next: Sanction | null) {
    setSelected(next);
    setText("");
    setAppealError(null);
  }
  async function submit() {
    if (!selected || !text.trim()) return;
    setBusy(true);
    setAppealError(null);
    try {
      await createAppeal(selected.sanctionId, text);
      selectSanction(null);
      await loadSanctions();
    } catch (e) {
      if (e instanceof ModerationApiError && e.code === "APPEAL_ALREADY_SUBMITTED") {
        await loadSanctions();
        selectSanction(null);
      } else {
        setAppealError(e instanceof Error ? e : new Error("Không gửi được khiếu nại."));
      }
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    inFlight.current++;
    try {
      await deleteAliasBlock(id);
    } catch {
      setError("Không thể bỏ chặn bí danh.");
    } finally {
      inFlight.current--;
      if (inFlight.current === 0) await loadBlocks(page);
    }
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <h1 className="text-2xl font-bold">Chế tài và khiếu nại</h1>
      <p className="text-sm text-muted">Xem quyết định chế tài và theo dõi khiếu nại của bạn.</p>
      {suspended && (
        <p role="status" className="rounded-md border border-warning p-4">
          Tài khoản đang bị đình chỉ. Bạn vẫn có thể xem quyết định và gửi khiếu nại.
        </p>
      )}
      {loadError && (
        <ErrorAlert
          message={loadError.message || "Không thể tải dữ liệu tài khoản."}
          hint={loadError instanceof ModerationApiError ? loadError.hint : undefined}
          correlationId={
            loadError instanceof ModerationApiError ? loadError.correlationId : undefined
          }
          onRetry={() => {
            setLoadError(null);
            void loadSanctions();
            if (showBlocks) void loadBlocks(page);
          }}
        />
      )}
      {error && (
        <p role="alert" className="min-w-0 overflow-wrap-anywhere text-danger">
          {error}
        </p>
      )}
      <div
        className={
          showBlocks
            ? "grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
            : "max-w-3xl"
        }
      >
        <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h2 className="text-xl font-semibold">Quyết định chế tài và khiếu nại</h2>
          {sanctionsLoaded && sanctions.length === 0 && !error && (
            <EmptyState
              className="mt-3 border-0 bg-transparent p-0 shadow-none"
              title="Chưa có quyết định chế tài nào"
              description="Các quyết định chế tài và trạng thái khiếu nại của bạn sẽ hiển thị tại đây."
            />
          )}
          {sanctions.map((item) => (
            <article
              key={item.sanctionId}
              className="my-3 min-w-0 overflow-wrap-anywhere rounded-md border p-4"
            >
              <p>{item.reason}</p>
              <p>
                {formatModerationDate(item.startsAt)}
                {item.endsAt ? ` – ${formatModerationDate(item.endsAt)}` : ""}
              </p>
              <p>Trạng thái khiếu nại: {appealStatusLabel(item.appealStatus)}</p>
              {!item.appealStatus && (
                <Button onClick={() => selectSanction(item)}>Gửi khiếu nại</Button>
              )}
            </article>
          ))}
        </section>
        {showBlocks && (
          <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
            <h2 className="text-xl font-semibold">Bí danh đã chặn</h2>
            {blocksLoaded && blocks.length === 0 && (
              <EmptyState
                className="mt-3 border-0 bg-transparent p-0 shadow-none"
                title="Chưa chặn bí danh nào"
                description="Các bí danh bạn đã chặn trong không gian ẩn danh sẽ hiển thị tại đây."
              />
            )}
            {blocks.map((item) => (
              <article
                key={item.blockId}
                className="my-2 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border p-3"
              >
                <span className="min-w-0 overflow-wrap-anywhere">
                  {item.alias} · {formatModerationDate(item.createdAt)}
                </span>
                <Button variant="secondary" onClick={() => void remove(item.blockId)}>
                  Bỏ chặn
                </Button>
              </article>
            ))}
            {totalPages > 1 && (
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    const p = Math.max(1, page - 1);
                    setPage(p);
                    void loadBlocks(p);
                  }}
                >
                  Trang trước
                </Button>
                <span>
                  Trang {page} / {totalPages}
                </span>
                <Button
                  variant="secondary"
                  onClick={() => {
                    const p = Math.min(totalPages, page + 1);
                    setPage(p);
                    void loadBlocks(p);
                  }}
                >
                  Trang sau
                </Button>
              </div>
            )}
          </section>
        )}
      </div>
      <Dialog
        open={selected !== null}
        onClose={() => selectSanction(null)}
        closeDisabled={busy}
        title="Gửi khiếu nại"
        description="Giải thích lý do bạn đề nghị xem xét lại quyết định."
        footer={
          <>
            <Button
              variant="secondary"
              disabledReason={busy ? "Đang gửi khiếu nại" : undefined}
              onClick={() => selectSanction(null)}
            >
              Đóng
            </Button>
            <Button
              loading={busy}
              disabledReason={
                !busy && !text.trim() ? "Nhập nội dung khiếu nại trước khi gửi." : undefined
              }
              onClick={() => void submit()}
            >
              Gửi khiếu nại
            </Button>
          </>
        }
      >
        {appealError && (
          <ErrorAlert
            message={appealError.message || "Không gửi được khiếu nại."}
            hint={appealError instanceof ModerationApiError ? appealError.hint : undefined}
            correlationId={
              appealError instanceof ModerationApiError ? appealError.correlationId : undefined
            }
          />
        )}
        <textarea
          aria-label="Nội dung khiếu nại"
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="min-h-32 w-full rounded-md border p-2"
        />
        <p>{text.length}/2000 ký tự</p>
      </Dialog>
    </div>
  );
}
