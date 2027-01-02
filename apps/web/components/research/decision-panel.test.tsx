import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { ResearchProjectDetail } from "@/lib/research/api-client";

import { DecisionPanel } from "./decision-panel";

const FULL_TEXT = "Bạn đã hướng dẫn đủ 2/2 đề tài. Chờ một đề tài nghiệm thu xong rồi nhận thêm.";

/** Thuộc tính khóa, không tính các lớp `disabled:` của Tailwind. */
const LOCKED = /\s(?:aria-)?disabled="/u;

const panel = (
  role: "ADVISOR" | "UNIT_OFFICER",
  status: "AWAITING_ADVISOR" | "AWAITING_UNIT",
  advisorFullText: string | null,
) => {
  const project = {
    id: "p1",
    status,
    myRoles: [role],
    unit: { id: "u1", name: "Đoàn trường Bách khoa" },
  } as unknown as ResearchProjectDetail;
  return renderToStaticMarkup(
    <DecisionPanel
      project={project}
      advisorFullText={advisorFullText}
      onChanged={vi.fn()}
      onStale={vi.fn()}
    />,
  );
};

const buttonOf = (markup: string, label: string) =>
  /<button[^>]*>/.exec(markup.slice(markup.lastIndexOf("<button", markup.indexOf(label))))?.[0];

describe("DecisionPanel", () => {
  it("còn suất: nói rõ đề tài chỉ được gửi sau khi giảng viên xác nhận", () => {
    const markup = panel("ADVISOR", "AWAITING_ADVISOR", null);
    expect(markup).toContain(
      "Sau khi bạn xác nhận, đề tài được gửi tới Đoàn trường Bách khoa để xét duyệt.",
    );
    expect(buttonOf(markup, "Xác nhận hướng dẫn")).not.toMatch(LOCKED);
  });

  it("đủ đề tài: nhắc hạn mức và khóa nút xác nhận", () => {
    const markup = panel("ADVISOR", "AWAITING_ADVISOR", FULL_TEXT);
    expect(markup).toContain(FULL_TEXT);
    expect(buttonOf(markup, "Xác nhận hướng dẫn")).toMatch(LOCKED);
  });

  it("bước của đơn vị chủ trì không bị hạn mức giảng viên khóa", () => {
    const markup = panel("UNIT_OFFICER", "AWAITING_UNIT", FULL_TEXT);
    expect(markup).not.toContain(FULL_TEXT);
    expect(buttonOf(markup, "Phê duyệt thực hiện")).not.toMatch(LOCKED);
  });
});
