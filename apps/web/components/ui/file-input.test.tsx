import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { FileInput } from "./file-input";

describe("FileInput", () => {
  it("hiển thị nhãn tiếng Việt mặc định khi chưa chọn tệp", () => {
    const html = renderToStaticMarkup(
      <FileInput id="report-file" accept=".pdf" aria-describedby="report-hint" />,
    );
    expect(html).toContain('type="file"');
    expect(html).toContain('id="report-file"');
    expect(html).toContain('accept=".pdf"');
    expect(html).toContain('aria-describedby="report-hint"');
    expect(html).toContain("Chọn tệp");
    expect(html).toContain("Chưa chọn tệp");
    expect(html).toContain('aria-hidden="true"');
  });

  it("hiển thị tên tệp được truyền vào", () => {
    const html = renderToStaticMarkup(<FileInput id="report-file" fileName="bao-cao.pdf" />);
    expect(html).toContain("bao-cao.pdf");
    expect(html).not.toContain("Chưa chọn tệp");
    expect(html).toContain("truncate");
  });
});
