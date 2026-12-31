import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AppearanceCard } from "./appearance-card";

const render = (
  status: string,
  prizeImageUrl: string | null = null,
  resultsBackgroundUrl: string | null = null,
) =>
  renderToStaticMarkup(
    <AppearanceCard
      competition={{
        id: "c-1",
        slug: "c-1",
        title: "Hackathon Xanh",
        status,
        appearance: {
          themeColor: "#0f766e",
          logoUrl: null,
          prizeEmblem: "CUP",
          prizeImageUrl,
          resultsBackgroundUrl,
        },
      }}
      saving={false}
      run={() => Promise.resolve(true)}
      onChange={() => undefined}
    />,
  );

describe("AppearanceCard", () => {
  it("đánh dấu lựa chọn đang lưu và xem trước đúng màu, đúng hình", () => {
    const html = render("PUBLISHED");
    expect(html).toMatch(/aria-label="Xanh ngọc" aria-pressed="true"/);
    expect(html).toContain('data-prize-emblem="CUP"');
    expect(html).toContain("--stage-accent");
    expect(html).not.toContain("Gỡ ảnh");
  });

  it("có ảnh tự tải thì ảnh thay hình có sẵn và gỡ được", () => {
    const html = render("PUBLISHED", "/api/v1/competitions/c-1/appearance/prize-image?v=1");
    expect(html).toContain('data-prize-emblem="IMAGE"');
    expect(html).toContain("Gỡ ảnh");
  });

  it("có ảnh nền tự thiết kế thì xem trước ngay dưới lớp phủ tối", () => {
    expect(render("PUBLISHED")).not.toContain("data-stage-backdrop");
    const url = "/api/v1/competitions/c-1/appearance/results-background?v=1";
    const html = render("PUBLISHED", null, url);
    expect(html).toContain("data-stage-backdrop");
    expect(html).toContain(url);
  });

  it("cuộc thi đã lưu trữ chỉ xem, không sửa", () => {
    const html = render("ARCHIVED");
    expect(html).not.toContain("<input");
    expect(html).toContain("đã lưu trữ");
  });
});
