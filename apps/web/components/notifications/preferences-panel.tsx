"use client";
// Cài đặt kênh nhận theo nhóm sự kiện (SC-19, N12).
import { useCallback, useEffect, useState } from "react";

import { LoadingSkeleton } from "@/components/ui";

import { parseApiError, type ApiError, type Pref } from "./notification-api";
import {
  createPreferenceQueue,
  type PreferenceQueue,
  type PreferenceStatus,
} from "./preference-queue";
import { PushDeviceCard, type PushApi } from "./push-device-card";
import { RequestErrorPanel } from "./request-error-panel";

/** Kênh người dùng tự bật tắt; IN_APP luôn bật, Zalo chưa gửi được. */
type ToggleChannel = "EMAIL" | "WEB_PUSH";
type RowState = { readonly status: PreferenceStatus; readonly error?: ApiError };

const GROUPS: Record<string, string> = {
  DROP_REMINDER: "Nhắc phiên ghép đội",
  REVEAL_ACCEPTED: "Đối tác chấp thuận",
  DEADLINE: "Hạn nộp",
  RESULTS: "Công bố kết quả",
  ROLE_EVENTS: "Sự kiện theo vai trò",
};
const CHANNEL_LABELS: Record<ToggleChannel, string> = {
  EMAIL: "Email",
  WEB_PUSH: "Thông báo trên thiết bị",
};
const GROUP_DESCRIPTIONS: Record<string, string> = {
  DROP_REMINDER: "Nhắc về phiên ghép đội sắp diễn ra.",
  REVEAL_ACCEPTED: "Báo khi yêu cầu kết nối được chấp thuận.",
  DEADLINE: "Nhắc hạn nộp hồ sơ và tài liệu.",
  RESULTS: "Báo khi kết quả được công bố.",
  ROLE_EVENTS: "Cập nhật hoạt động liên quan đến vai trò của bạn.",
};

interface PreferencesPanelProps {
  readonly pushPublicKey: string | null;
  readonly load: (signal: AbortSignal) => Promise<readonly Pref[]>;
  readonly save: (group: string, channels: readonly string[]) => Promise<readonly string[]>;
  readonly sendPushSubscription: PushApi;
}

export function PreferencesPanel({
  pushPublicKey,
  load,
  save,
  sendPushSubscription,
}: PreferencesPanelProps) {
  const [prefs, setPrefs] = useState<readonly Pref[] | null>(null);
  const [rows, setRows] = useState<Readonly<Record<string, RowState>>>({});
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const channels: readonly ToggleChannel[] = pushPublicKey ? ["EMAIL", "WEB_PUSH"] : ["EMAIL"];

  const [queue] = useState<PreferenceQueue>(() =>
    createPreferenceQueue({
      save,
      onChange: (group, update) => {
        setPrefs(
          (current) =>
            current?.map((item) =>
              item.eventGroup === group ? { ...item, channels: [...update.channels] } : item,
            ) ?? null,
        );
        setRows((current) => ({
          ...current,
          [group]: {
            status: update.status,
            error:
              update.status === "error"
                ? parseApiError(update.error, "Không thể lưu tùy chọn.")
                : undefined,
          },
        }));
      },
    }),
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .then((loaded) => {
        if (controller.signal.aborted) return;
        for (const item of loaded) queue.load(item.eventGroup, item.channels);
        setPrefs(loaded);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoadError(parseApiError(error));
      });
    return () => controller.abort();
  }, [attempt, load, queue]);

  /** Lần đầu bật trên thiết bị thì bật luôn cho mọi nhóm; đã từng chọn nhóm thì giữ nguyên lựa chọn. */
  const enablePushForGroups = useCallback(async () => {
    if (!prefs || prefs.some((item) => item.channels.includes("WEB_PUSH"))) return;
    for (const item of prefs) await queue.toggle(item.eventGroup, "WEB_PUSH", true);
  }, [prefs, queue]);

  return (
    <section aria-label="Cài đặt kênh nhận" className="min-w-0">
      {loadError && (
        <RequestErrorPanel
          error={loadError}
          onRetry={() => {
            setLoadError(null);
            setAttempt((current) => current + 1);
          }}
        />
      )}
      {prefs === null ? (
        !loadError && (
          <LoadingSkeleton variant="lines" count={6} label="Đang tải cài đặt kênh nhận" />
        )
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[2fr_1fr]">
          <div className="min-w-0">
            <p className="mb-3 text-sm text-text">
              Thông báo trong ứng dụng luôn bật cho mọi nhóm.{" "}
              {pushPublicKey
                ? "Khi thiết bị đã nhận thông báo, bạn không nhận thêm email; email chỉ dùng khi không gửi được tới thiết bị."
                : "Bạn có thể bật hoặc tắt thêm email cho từng nhóm."}
            </p>
            <div className="divide-y divide-border rounded-xl border border-border bg-surface">
              {prefs.map((preference) => (
                <PreferenceRow
                  key={preference.eventGroup}
                  preference={preference}
                  channels={channels}
                  state={rows[preference.eventGroup]}
                  onToggle={(channel, enabled) =>
                    void queue.toggle(preference.eventGroup, channel, enabled)
                  }
                />
              ))}
            </div>
          </div>
          <div className="grid h-fit min-w-0 gap-4 max-lg:contents">
            {pushPublicKey && prefs.length > 0 && (
              <PushDeviceCard
                publicKey={pushPublicKey}
                send={sendPushSubscription}
                onEnabled={enablePushForGroups}
              />
            )}
            <aside className="rounded-xl border border-border bg-surface p-4">
              <h2 className="text-base font-semibold">Nhận thông báo trên iPhone, iPad</h2>
              <p className="mt-2 text-sm text-muted">
                Mở trang này bằng Safari, chạm nút Chia sẻ rồi chọn “Thêm vào Màn hình chính” để
                nhận thông báo.
              </p>
              <h2 className="mt-4 text-base font-semibold">Cài ứng dụng trên Android</h2>
              <p className="mt-2 text-sm text-muted">
                Mở trang này bằng Chrome, chạm menu ba chấm rồi chọn “Thêm vào màn hình chính” hoặc
                “Cài đặt ứng dụng”.
              </p>
              {!pushPublicKey && (
                <p className="mt-4 text-sm text-muted">
                  Hệ thống chưa bật thông báo trên thiết bị.
                </p>
              )}
            </aside>
          </div>
        </div>
      )}
    </section>
  );
}

function PreferenceRow({
  preference,
  channels,
  state,
  onToggle,
}: {
  readonly preference: Pref;
  readonly channels: readonly ToggleChannel[];
  readonly state: RowState | undefined;
  readonly onToggle: (channel: ToggleChannel, enabled: boolean) => void;
}) {
  const baseId = `pref-${preference.eventGroup}`;
  const headingId = `${baseId}-name`;
  return (
    <article
      aria-labelledby={headingId}
      className="grid min-w-0 gap-x-6 gap-y-2 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
    >
      <div className="min-w-0">
        <h2 id={headingId} className="text-base font-semibold">
          {GROUPS[preference.eventGroup] ?? preference.eventGroup}
        </h2>
        <p className="mt-1 text-sm text-muted">
          {GROUP_DESCRIPTIONS[preference.eventGroup] ?? "Cập nhật thông báo theo nhóm sự kiện này."}
        </p>
      </div>
      <div className="flex flex-col sm:items-end">
        <div className="flex min-h-touch flex-wrap items-center gap-x-4">
          {channels.map((channel) => {
            const id = `${baseId}-${channel.toLowerCase()}`;
            const isOn = preference.channels.includes(channel);
            return (
              <label key={channel} htmlFor={id} className="flex min-h-touch items-center gap-2">
                <input
                  id={id}
                  type="checkbox"
                  role="switch"
                  checked={isOn}
                  aria-checked={isOn}
                  aria-labelledby={`${headingId} ${id}-label`}
                  onChange={(event) => onToggle(channel, event.target.checked)}
                />
                <span id={`${id}-label`}>{CHANNEL_LABELS[channel]}</span>
              </label>
            );
          })}
        </div>
        <p role="status" className="text-sm text-muted">
          {state?.status === "saving" ? "Đang lưu…" : state?.status === "saved" ? "Đã lưu" : null}
        </p>
      </div>
      {state?.error && (
        <p role="alert" className="text-sm text-danger sm:col-span-2">
          {state.error.message} Lựa chọn đã trở về như trước, hãy thử lại.
          {state.error.correlationId && ` Mã tham chiếu: ${state.error.correlationId}`}
        </p>
      )}
    </article>
  );
}
