"use client";

import { useEffect, useState } from "react";
import type { DropRoomDetail } from "@ud-nexus/core";

import { ErrorAlert, LoadingSkeleton } from "@/components/ui";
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
      <section className="mx-auto max-w-2xl">
        <h1 className="sr-only">Phòng thảo luận</h1>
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
      <section className="mx-auto flex max-w-2xl flex-col gap-4">
        <h1 className="text-xl text-text sm:text-2xl">Phòng thảo luận</h1>
        <LoadingSkeleton variant="lines" count={6} label="Đang tải phòng thảo luận" />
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
