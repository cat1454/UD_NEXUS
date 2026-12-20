"use client";
import { useState } from "react";
import {
  ModerationActionMenu,
  ReportDialog,
  AliasBlockConfirmDialog,
} from "@/components/moderation";

export function ModerationPreview() {
  const [open, setOpen] = useState(false);
  return (
    <main className="mx-auto flex min-w-0 max-w-4xl flex-col gap-6 px-4 py-8">
      <h1 className="text-2xl font-bold">Xem trước kiểm duyệt</h1>
      <section>
        <h2>Bài đăng</h2>
        <ModerationActionMenu
          reportTarget={{ targetType: "FEED_POST", targetId: "preview-post" }}
          blockTarget={{
            contextType: "FEED_POST",
            contextId: "preview-post",
            alias: "Bí danh mẫu",
          }}
        />
      </section>
      <section>
        <h2>Bình luận</h2>
        <ModerationActionMenu
          reportTarget={{ targetType: "FEED_COMMENT", targetId: "preview-comment" }}
          blockTarget={{
            contextType: "FEED_POST",
            contextId: "preview-post",
            alias: "Bí danh mẫu",
          }}
        />
      </section>
      <section>
        <h2>Tin nhắn phòng thảo luận</h2>
        <ModerationActionMenu
          reportTarget={{ targetType: "DROP_MESSAGE", targetId: "preview-message" }}
          blockTarget={{
            contextType: "DROP_ROOM",
            contextId: "preview-room",
            alias: "Bí danh mẫu",
          }}
        />
      </section>
      <button className="min-h-touch" onClick={() => setOpen(true)}>
        Mở hộp thoại chặn
      </button>
      <AliasBlockConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        contextType="DROP_ROOM"
        contextId="preview-room"
        alias="Bí danh mẫu"
      />
      <ReportDialog
        open={false}
        onClose={() => undefined}
        targetType="SAVED_CONNECTION_MESSAGE"
        targetId="preview-saved"
      />
    </main>
  );
}
