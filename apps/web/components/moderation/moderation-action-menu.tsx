"use client";
import { useRef, useState } from "react";
import { actionStyles } from "@/components/ui/action-styles";
import { Button } from "@/components/ui/button";
import { ReportDialog } from "./report-dialog";
import { AliasBlockConfirmDialog } from "./alias-block-dialog";
import type { BlockContextType, ReportTargetType } from "@/lib/moderation/moderation-api-client";
type Props = {
  reportTarget?: { targetType: ReportTargetType; targetId: string; targetLabel?: string };
  blockTarget?: {
    contextType: BlockContextType;
    contextId: string;
    alias: string;
    activeBlockId?: string;
  };
};
export function ModerationActionMenu({ reportTarget, blockTarget }: Props) {
  const [menu, setMenu] = useState(false),
    [report, setReport] = useState(false),
    [block, setBlock] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  function closeDialog(action: () => void) {
    action();
    setTimeout(() => menuButtonRef.current?.focus(), 0);
  }
  return (
    <div className="relative inline-flex">
      <button
        ref={menuButtonRef}
        type="button"
        className={actionStyles("secondary")}
        aria-expanded={menu}
        aria-haspopup="menu"
        onClick={() => setMenu((v) => !v)}
      >
        Thao tác kiểm duyệt
      </button>
      {menu && (
        <div
          role="menu"
          className="absolute right-0 top-full z-10 min-w-48 rounded-md border bg-surface p-1 shadow-md"
        >
          {reportTarget && (
            <Button
              className="w-full justify-start"
              role="menuitem"
              variant="text"
              onClick={() => {
                setMenu(false);
                setReport(true);
              }}
            >
              Báo cáo vi phạm
            </Button>
          )}
          {blockTarget && (
            <Button
              className="w-full justify-start"
              role="menuitem"
              variant="text"
              onClick={() => {
                setMenu(false);
                setBlock(true);
              }}
            >
              Chặn bí danh
            </Button>
          )}
        </div>
      )}
      {reportTarget && (
        <ReportDialog
          open={report}
          onClose={() => closeDialog(() => setReport(false))}
          {...reportTarget}
        />
      )}
      {blockTarget && (
        <AliasBlockConfirmDialog
          open={block}
          onClose={() => closeDialog(() => setBlock(false))}
          {...blockTarget}
        />
      )}
    </div>
  );
}
