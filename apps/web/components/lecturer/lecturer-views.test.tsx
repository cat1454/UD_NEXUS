import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { Viewer } from "@/components/shell/navigation";
import type { LecturerLinkState } from "@/lib/lecturer/link-state";
import type { LecturerOverview } from "@/lib/lecturer/overview";

import { LecturerLinkView } from "./lecturer-link-view";
import { LecturerOverviewView } from "./lecturer-overview-view";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

const VIEWER: Viewer = {
  displayName: "Trần Văn Minh",
  system: "STAFF",
  suspended: false,
  organizer: false,
  judge: false,
  mentor: false,
  advisor: true,
  researchUnit: false,
};

const OVERVIEW: LecturerOverview = {
  waitingProjects: [],
  waitingCount: 0,
  slots: { advising: 0, max: 2, accepted: 0 },
  invitationCount: 0,
};

const link = (state: LecturerLinkState) => renderToStaticMarkup(<LecturerLinkView state={state} />);
const overview = (changes: Partial<LecturerOverview> = {}, viewer = {}) =>
  renderToStaticMarkup(
    <LecturerOverviewView
      viewer={{ ...VIEWER, ...viewer }}
      overview={{ ...OVERVIEW, ...changes }}
    />,
  );

describe("LecturerLinkView", () => {
  it("chưa xác minh: có ô email cán bộ và nút gửi mã", () => {
    const markup = link({ kind: "verify" });
    expect(markup).toContain("Email cán bộ của trường");
    expect(markup).toContain("Gửi mã OTP");
    expect(markup).not.toContain("Về trang chủ");
  });

  it("tên miền dùng chung: cho gửi yêu cầu, hiện lý do nếu lần trước bị từ chối", () => {
    const state = { kind: "request", schoolEmail: "gv@vku.udn.vn" } as const;
    expect(link({ ...state, rejectedReason: null })).not.toContain("Yêu cầu trước bị từ chối");
    const rejected = link({ ...state, rejectedReason: "Không có trong danh sách khoa" });
    expect(rejected).toContain("Yêu cầu trước bị từ chối");
    expect(rejected).toContain("Không có trong danh sách khoa");
    expect(rejected).toContain("Gửi yêu cầu");
  });

  it("đang chờ duyệt, còn việc của sinh viên hoặc đã là sinh viên: chỉ hướng dẫn, không có nút gửi", () => {
    const states: LecturerLinkState[] = [
      { kind: "pending", schoolEmail: "gv@vku.udn.vn", createdAt: "2026-12-24T01:00:00.000Z" },
      { kind: "student-work" },
      { kind: "student-account" },
    ];
    const titles = [
      "Yêu cầu đang chờ duyệt",
      "còn đội thi hoặc đề tài",
      "đã xác minh là sinh viên",
    ];
    states.forEach((state, index) => {
      const markup = link(state);
      expect(markup).toContain(titles[index]);
      expect(markup).not.toContain("<button");
      expect(markup).toContain("Về trang chủ");
    });
  });
});

describe("LecturerOverviewView", () => {
  it("chưa có việc: trạng thái trống, không có nút xem lời mời hay không gian khác", () => {
    const markup = overview();
    expect(markup).toContain("Không có đề tài chờ xác nhận");
    expect(markup).toContain("0/2 đề tài");
    expect(markup).not.toContain("Xem lời mời");
    expect(markup).not.toContain("Không gian khác của bạn");
  });

  it("có việc: liên kết tới đề tài, lời mời và không gian được cấp", () => {
    const markup = overview(
      {
        waitingProjects: [
          { id: "p1", title: "Đề tài A", leadName: "An", updatedAt: "2026-12-24T01:00:00.000Z" },
        ],
        waitingCount: 1,
        invitationCount: 2,
      },
      { judge: true },
    );
    expect(markup).toContain('href="/research/p1"');
    expect(markup).toContain("Bạn có 2 lời mời");
    expect(markup).toContain("Không gian khác của bạn");
  });

  it("đủ giới hạn thì báo chưa nhận thêm được", () => {
    const markup = overview({ slots: { advising: 2, max: 2, accepted: 0 } });
    expect(markup).toContain("chưa nhận thêm được");
    expect(markup).not.toContain("qua đề tài gợi ý");
  });

  it("nhận nhiều sinh viên hơn số suất thì báo trước", () => {
    const markup = overview({ slots: { advising: 0, max: 2, accepted: 4 } });
    expect(markup).toContain("Bạn đã nhận 4 sinh viên qua đề tài gợi ý và còn 2 suất hướng dẫn.");
    expect(markup).toContain("chỉ xác nhận được thuyết minh của 2 người");
  });
});
