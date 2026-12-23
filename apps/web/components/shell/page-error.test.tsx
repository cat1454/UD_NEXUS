import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PageError, readErrorDigest } from "./page-error";

const render = (error: unknown) =>
  renderToStaticMarkup(<PageError error={error} onRetry={() => undefined} />);

describe("PageError", () => {
  it("có nút Thử lại, lối về trang chủ và không in nội dung lỗi", () => {
    const html = render(new Error("connect ECONNREFUSED 10.0.0.5:5432"));

    expect(html).toContain("Thử lại");
    expect(html).toContain('href="/"');
    expect(html).not.toContain("ECONNREFUSED");
    expect(html).not.toContain("Mã lỗi");
  });

  it("hiện mã lỗi của máy chủ để đối chiếu với log", () => {
    expect(render(Object.assign(new Error("x"), { digest: "318425" }))).toContain("318425");
  });
});

describe("readErrorDigest", () => {
  it.each([null, undefined, "lỗi", {}, { digest: 5 }, { digest: "" }])(
    "trả null khi %j không có mã",
    (value) => {
      expect(readErrorDigest(value)).toBeNull();
    },
  );
});
