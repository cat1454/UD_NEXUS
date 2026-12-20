"use client";

import { useEffect, useState } from "react";
import type { DropRoomDetail } from "@ud-nexus/core";

import { ErrorAlert } from "@/components/ui";
import { requestPortalJson } from "@/lib/portal/api-client";

import { Choice } from "./choice";
import { Discussion } from "./discussion";

export function RoomWorkspace({ roomId }: { readonly roomId: string }) {
  const [room, setRoom] = useState<DropRoomDetail>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    async function load() {
      const result = await requestPortalJson<DropRoomDetail>(`/api/v1/drop-rooms/${roomId}`);
      if (!alive) return;
      if (!result.ok) {
        setError(result.problem.message);
        setRoom(undefined);
        return;
      }
      setError("");
      setRoom(result.data);
    }
    void load();
    return () => {
      alive = false;
    };
  }, [attempt, roomId]);

  if (error) {
    return (
      <section className="mx-auto max-w-2xl space-y-4 px-4 py-8">
        <ErrorAlert
          title="Không tải được phòng thảo luận"
          message={error}
          onRetry={() => {
            setError("");
            setAttempt((v) => v + 1);
          }}
          retryLabel="Thử lại"
        />
      </section>
    );
  }

  if (!room) {
    return (
      <section className="mx-auto max-w-2xl px-4 py-8">
        <p role="status" className="text-sm text-muted">
          Đang tải phòng ghép đội…
        </p>
      </section>
    );
  }

  if (room.status === "DISCUSSING") {
    return (
      <Discussion
        key={`discussing-${roomId}`}
        roomId={roomId}
        initialRoom={room}
        onNonDiscussing={(next) => setRoom(next)}
      />
    );
  }

  return (
    <Choice
      key={`choice-${roomId}`}
      id={roomId}
      initialRoom={room}
      onDiscussing={(next) => setRoom(next)}
    />
  );
}
