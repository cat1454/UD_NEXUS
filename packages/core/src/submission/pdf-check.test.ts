import { deflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { inspectPdf } from "./pdf-check";

const CATALOG = "1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n";
const PAGES = "2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n";
const PAGE = "3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>\nendobj\n";
const TRAILER = "trailer\n<</Root 1 0 R/Size 9>>\nstartxref\n0\n%%EOF\n";

const JAVASCRIPT = "<</S/JavaScript/JS(app.alert\\(1\\))>>";

function pdf(extra: string | Buffer = "", trailer = TRAILER) {
  return Buffer.concat([
    Buffer.from(`%PDF-1.7\n%\xe2\xe3\xcf\xd3\n${CATALOG}${PAGES}${PAGE}`, "latin1"),
    Buffer.isBuffer(extra) ? extra : Buffer.from(extra, "latin1"),
    Buffer.from(trailer, "latin1"),
  ]);
}

function stream(dictionary: string, data: Buffer | string) {
  const content = Buffer.isBuffer(data) ? data : Buffer.from(data, "latin1");
  return Buffer.concat([
    Buffer.from(`7 0 obj\n<<${dictionary}/Length ${content.length}>>\nstream\n`, "latin1"),
    content,
    Buffer.from("\nendstream\nendobj\n", "latin1"),
  ]);
}

function objectStream(content: string, dictionary = "/Type/ObjStm/N 1/First 4/Filter/FlateDecode") {
  return stream(dictionary, deflateSync(Buffer.from(`8 0 ${content}`, "latin1")));
}

const accepted = { ok: true };
const active = { ok: false, reason: "ACTIVE_CONTENT" };
const encrypted = { ok: false, reason: "ENCRYPTED" };
const unreadable = { ok: false, reason: "UNREADABLE" };

describe("inspectPdf", () => {
  it.each([
    ["tệp tối thiểu", pdf()],
    [
      "liên kết web, mục lục và trang mở đầu",
      pdf(
        "4 0 obj\n<</S/URI/URI(https://example.com)>>\nendobj\n" +
          "5 0 obj\n<</Type/Outlines/First 6 0 R/Last 6 0 R/Count 1>>\nendobj\n" +
          "6 0 obj\n<</OpenAction[3 0 R/Fit]/A<</S/GoTo/D[3 0 R/Fit]>>>>\nendobj\n",
      ),
    ],
    [
      "chuỗi và chú thích chỉ nhắc tới JavaScript",
      pdf("4 0 obj\n<</Title(HTML/CSS/JS \\(/JavaScript\\) (/Launch))>> % /JS\nendobj\n"),
    ],
    [
      "object stream nén có tiêu đề nhắc tới JavaScript",
      pdf(objectStream("<</Title(HTML/CSS/JS)>>")),
    ],
    ["object stream không nén", pdf(stream("/Type/ObjStm/N 1/First 4", "8 0 <</A/B>>"))],
    ["nội dung trang có chữ /JS", pdf(stream("", "BT (/JS /JavaScript) Tj /JS gs ET"))],
    ["object thiếu endobj", pdf("4 0 obj\n<</A/B>>\n5 0 obj\n<</A/B>>\nendobj\n")],
  ])("nhận %s", async (_, file) => {
    await expect(inspectPdf(file)).resolves.toEqual(accepted);
  });

  it.each([
    ["JavaScript", `4 0 obj\n${JAVASCRIPT}\nendobj\n`],
    ["lệnh mở chương trình", "4 0 obj\n<</S/Launch/F(calc.exe)>>\nendobj\n"],
    ["tệp đính kèm", stream("/Type/EmbeddedFile", "MZ")],
    ["mở tệp ở máy khác", "4 0 obj\n<</S/GoToR/F(\\\\\\\\host\\\\a.pdf)>>\nendobj\n"],
    ["gửi biểu mẫu", "4 0 obj\n<</S/SubmitForm/F(https://example.com)>>\nendobj\n"],
    ["đa phương tiện", "4 0 obj\n<</Subtype/RichMedia>>\nendobj\n"],
    ["biểu mẫu XFA", "4 0 obj\n<</XFA 5 0 R>>\nendobj\n"],
    ["tên viết bằng mã #xx", "4 0 obj\n<</S/J#61vaScript>>\nendobj\n"],
    ["tên nằm riêng trong một object", "4 0 obj /Launch endobj\n"],
    ["JavaScript trong object stream nén", objectStream(JAVASCRIPT)],
    ["object stream thiếu /Type", objectStream(JAVASCRIPT, "/N 1/First 4/Filter[/FlateDecode]")],
    ["object giấu trong chú thích", `% 4 0 obj ${JAVASCRIPT} endobj\n`],
    ["object giấu trong stream khác", stream("", `4 0 obj ${JAVASCRIPT} endobj`)],
    ["chú thích chen trước từ khóa obj", `4 0 %x\nobj ${JAVASCRIPT} endobj\n`],
    ["số dính liền từ khóa obj", `4 0obj${JAVASCRIPT}endobj\n`],
    ["ngoặc lệch quanh từ khóa stream", "4 0 obj\n<</A ] stream /S/JavaScript>>\nendobj\n"],
    [
      "endstream giả trong object stream không nén",
      stream("/N 1/First 5", `8 12 (endstream) ${JAVASCRIPT}`),
    ],
  ])("từ chối %s", async (_, extra) => {
    await expect(inspectPdf(pdf(extra))).resolves.toEqual(active);
  });

  it("từ chối tệp mã hóa", async () => {
    await expect(
      inspectPdf(pdf("", TRAILER.replace("/Size", "/Encrypt 5 0 R/Size"))),
    ).resolves.toEqual(encrypted);
    await expect(inspectPdf(pdf(stream("/Type/XRef/Encrypt 5 0 R", "")))).resolves.toEqual(
      encrypted,
    );
  });

  it.each([
    ["không phải PDF", Buffer.from("%PDF-1.7\nkhông có object")],
    ["thiếu danh mục trang", Buffer.from(`%PDF-1.7\n${CATALOG.replace("/Pages 2 0 R", "")}`)],
    ["dữ liệu nén hỏng", pdf(stream("/N 1/First 4/Filter/FlateDecode", "hỏng"))],
    ["bộ lọc trỏ sang object khác", pdf(objectStream(JAVASCRIPT, "/N 1/First 4/Filter 5 0 R"))],
    [
      "bộ lọc nhiều lớp",
      pdf(objectStream(JAVASCRIPT, "/N 1/First 4/Filter[/FlateDecode/ASCIIHexDecode]")),
    ],
    [
      "vị trí đầu trỏ sang object khác",
      pdf(objectStream(JAVASCRIPT, "/N 1/First 4 0 R/Filter/FlateDecode")),
    ],
    [
      "khóa /First mâu thuẫn",
      pdf(objectStream(JAVASCRIPT, "/N 1/First 4/First 9/Filter/FlateDecode")),
    ],
    ["phần đầu object stream lạ", pdf(objectStream("<<>>", "/N 1/First 6/Filter/FlateDecode"))],
    ["object lồng quá sâu", pdf(`4 0 obj ${"[".repeat(5_000)} endobj\n`)],
  ])("từ chối %s vì không đọc được cấu trúc", async (_, file) => {
    await expect(inspectPdf(file)).resolves.toEqual(unreadable);
  });

  it.each([
    ["dữ liệu nén phình to", () => objectStream(" ".repeat(40 * 1024 * 1024))],
    [
      "nhiều object chồng lên nhau",
      () => `${"4 0 obj(".repeat(100_000)}${" ".repeat(1024 * 1024)}`,
    ],
  ])("dừng sớm với %s", async (_, build) => {
    const file = pdf(build());
    const startedAt = performance.now();
    await expect(inspectPdf(file)).resolves.toEqual(unreadable);
    expect(performance.now() - startedAt).toBeLessThan(5_000);
  });
});
