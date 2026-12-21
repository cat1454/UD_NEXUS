// Kiểm cấu trúc HTML và thuộc tính ARIA của khung chat dùng chung (render tĩnh, không cần DOM).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PhaseTimerBar, PhaseTimerChip, phaseTone } from "../phase-timer";

import { ActionMenu } from "./action-menu";
import { BlockedNotice, ChannelHeader, SourceLine } from "./channel-parts";
import { ChatComposer } from "./chat-composer";
import { ChatLog } from "./chat-log";

const html = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("ChatLog", () => {
  const messages = [
    {
      id: "1",
      text: "Mình làm ở mảng vận hành chợ.",
      author: "Rái cá Kinh doanh",
      isMine: false,
      createdAt: "2026-12-22T13:03:00.000Z",
      pinned: true,
    },
    {
      id: "2",
      text: "Vậy túi thuê lại phải lấy nhanh.",
      author: "Bạn",
      isMine: true,
      createdAt: "2026-12-22T13:04:00.000Z",
    },
  ];

  it("là vùng log đọc lịch sự, mỗi tin chỉ ghi giờ HH:mm và đánh dấu ý đã ghim", () => {
    const markup = html(<ChatLog messages={messages} label="Tin nhắn trong phòng" />);
    expect(markup).toContain('role="log"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain('aria-label="Tin nhắn trong phòng"');
    expect(markup).toContain(">20:03</time>");
    expect(markup).not.toContain("GMT+7");
    expect(markup.match(/Đã ghim/g)).toHaveLength(1);
    expect(markup).toContain("ui-msg-in");
    expect(markup).toContain("flex-row-reverse");
  });

  it("hiện trạng thái trống và nút tải tin cũ", () => {
    const markup = html(
      <ChatLog
        messages={[]}
        label="Tin nhắn"
        emptyState="Chưa có tin nhắn nào"
        older={{ hasOlder: true, loading: false, onLoad: () => {} }}
      />,
    );
    expect(markup).toContain("Chưa có tin nhắn nào");
    expect(markup).toContain("Tải tin nhắn cũ hơn");
  });
});

describe("ChatComposer", () => {
  it("dùng ô nhiều dòng có nhãn, nút Gửi bị khóa khi chưa có nội dung", () => {
    const markup = html(
      <ChatComposer value="" onChange={() => {}} onSubmit={() => {}} label="Tin nhắn gửi Gió" />,
    );
    expect(markup).toContain("<textarea");
    expect(markup).toContain('<label for="');
    expect(markup).toContain("Tin nhắn gửi Gió");
    expect(markup).toMatch(/<button aria-disabled="true" type="submit"/);
  });

  it("chỉ hiện bộ đếm khi gần chạm giới hạn và báo quá giới hạn", () => {
    const short = html(
      <ChatComposer value="Chào" onChange={() => {}} onSubmit={() => {}} label="Tin" />,
    );
    expect(short).not.toContain("/1000");
    const long = html(
      <ChatComposer value={"a".repeat(1001)} onChange={() => {}} onSubmit={() => {}} label="Tin" />,
    );
    expect(long).toContain("1001/1000");
    expect(long).toContain('aria-invalid="true"');
  });
});

describe("PhaseTimer", () => {
  it("chữ thường, chỉ chuyển màu cảnh báo ở 60 giây cuối, không dùng màu đỏ", () => {
    expect(phaseTone(462)).toBe("normal");
    expect(phaseTone(120)).toBe("normal");
    expect(phaseTone(61)).toBe("normal");
    expect(phaseTone(60)).toBe("warning");
    expect(phaseTone(1)).toBe("warning");
    expect(phaseTone(0)).toBe("expired");
  });

  it("có một tên đọc duy nhất, chữ nhìn thấy có nhãn Còn", () => {
    const markup = html(
      <PhaseTimerChip remainingSeconds={462} totalSeconds={480} spokenText="Còn 7 phút 42 giây." />,
    );
    expect(markup).toContain('role="timer"');
    expect(markup).toContain('aria-label="Còn 7 phút 42 giây."');
    expect(markup).toContain("Còn 7:42");
    expect(markup).not.toContain("sr-only");
    const critical = html(
      <PhaseTimerChip remainingSeconds={45} totalSeconds={480} spokenText="Còn 45 giây." />,
    );
    expect(critical).toContain("ui-attention");
    expect(critical).toContain("text-warning");
    expect(critical).not.toContain("danger");
    expect(html(<PhaseTimerBar remainingSeconds={45} totalSeconds={90} />)).toContain("width:50%");
  });
});

describe("Đầu kênh và menu thao tác", () => {
  it("menu ⋯ là nút thật có aria-expanded, đóng khi chưa bấm", () => {
    const markup = html(
      <ActionMenu
        label="Thao tác với kênh của Gió"
        items={[{ key: "leave", label: "Rời kênh", onSelect: () => {} }]}
      />,
    );
    expect(markup).toContain('aria-label="Thao tác với kênh của Gió"');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).not.toContain("Rời kênh");
    expect(html(<ActionMenu label="Trống" items={[]} />)).toBe("");
  });

  it("đầu kênh lấy bí danh làm h1 và có liên kết quay lại", () => {
    const markup = html(
      <ChannelHeader
        backHref="/connections"
        backLabel="Về danh sách kết nối"
        title="Hải âu Vận hành"
        meta={
          <SourceLine
            source="Bảng tin"
            snapshot={{ text: "còn 9 giờ", percent: 12, tone: "warning" }}
          />
        }
        timeLeft={{ text: "còn 9 giờ", percent: 12, tone: "warning" }}
      />,
    );
    expect(markup).toMatch(/<h1[^>]*>Hải âu Vận hành<\/h1>/);
    expect(markup).toContain('aria-label="Về danh sách kết nối"');
    expect(markup).toContain("Còn 9 giờ");
    expect(markup).toContain("text-warning");
    expect(markup).toContain("width:12%");
  });

  it("chặn thành công là xác nhận dịu, không phải màn lỗi", () => {
    const markup = html(
      <BlockedNotice alias="Gió" backHref="/connections" backLabel="Về danh sách kết nối" />,
    );
    expect(markup).toContain('role="status"');
    expect(markup).not.toContain('role="alert"');
    expect(markup).toContain("Đã chặn Gió");
    expect(markup).toContain("chỉ đọc");
  });
});
