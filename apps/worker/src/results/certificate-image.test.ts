import { Resvg } from "@resvg/resvg-js";
import { describe, expect, it } from "vitest";

import {
  FONT_OPTIONS,
  TEXT_WIDTH,
  fitText,
  renderCertificatePng,
  type CertificateData,
} from "./certificate-image";

const DATA: CertificateData = {
  teamName: "Những Người Giữ Biển Đà Nẵng",
  awardTitle: "Giải Nhất",
  competitionTitle: "Sáng tạo Xanh 2027",
  organizerName: "Đoàn Thanh niên Đại học Đà Nẵng",
  universities: ["Trường Đại học Bách khoa", "Trường Đại học Kinh tế"],
  publishedAt: new Date("2026-12-23T03:00:00Z"),
};
const VIETNAMESE_LOWER =
  "aàáảãạăằắẳẵặâầấẩẫậbcdđeèéẻẽẹêềếểễệghiìíỉĩịklmnoòóỏõọôồốổỗộơờớởỡợpqrstuùúủũụưừứửữựvxyỳýỷỹỵ";
const VIETNAMESE = [...VIETNAMESE_LOWER, ...VIETNAMESE_LOWER.toUpperCase()];
const png = (data: Partial<CertificateData> = {}) =>
  Buffer.from(renderCertificatePng({ ...DATA, ...data }));

describe("phông của chứng nhận", () => {
  it.each([400, 700])("có đủ chữ tiếng Việt, mỗi chữ một hình riêng (độ đậm %i)", (weight) => {
    const draw = (char: string) =>
      new Resvg(
        `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="80"><text x="8" y="60" font-size="48" font-family="Be Vietnam Pro" font-weight="${weight}">${char}</text></svg>`,
        { font: FONT_OPTIONS },
      )
        .render()
        .pixels.toString("base64");
    // Chữ thiếu trong phông đều ra cùng một hình với ký tự không tồn tại nên sẽ bị trùng.
    const shapes = [draw("\uE000"), ...VIETNAMESE.map(draw)];
    expect(new Set(shapes).size).toBe(VIETNAMESE.length + 1);
  });
});

describe("renderCertificatePng", () => {
  it("ra ảnh PNG 2000 × 1414 và luôn giống nhau với cùng dữ liệu", () => {
    const image = png();
    expect(image.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([2000, 1414]);
    expect(png().equals(image)).toBe(true);
  });

  it("chữ dấu tổ hợp (NFD) ra cùng ảnh với chữ dựng sẵn (NFC)", () => {
    expect(png({ teamName: DATA.teamName.normalize("NFD") }).equals(png())).toBe(true);
  });

  it("tên đội có ký tự đặc biệt của XML hoặc ký tự điều khiển không làm hỏng ảnh", () => {
    const plain = png({ teamName: 'R&D <Biển> "Xanh"' });
    expect(png({ teamName: 'R&D\u0007<Biển>\u0000"Xanh"' }).equals(plain)).toBe(true);
    expect(plain.equals(png())).toBe(false);
  });
});

describe("fitText", () => {
  const style = { size: 46, bold: true };
  const widthOf = (line: string, size: number) =>
    new Resvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="5000" height="200"><text x="0" y="100" font-size="${size}" font-family="Be Vietnam Pro" font-weight="700">${line}</text></svg>`,
      { font: FONT_OPTIONS },
    ).getBBox()!.width;

  it("tên ngắn giữ một dòng, đúng cỡ chữ gốc", () => {
    expect(fitText("  Đội   Sóng ", style, 2)).toMatchObject({ size: 46, lines: ["Đội Sóng"] });
  });

  it("tên dài xuống dòng, thu nhỏ và giữ đủ chữ", () => {
    const name = "Nhóm nghiên cứu ứng dụng trí tuệ nhân tạo phục vụ cộng đồng miền Trung";
    const block = fitText(name, style, 2);
    expect(block.lines.join(" ")).toBe(name);
    expect(block.lines).toHaveLength(2);
    for (const line of block.lines) {
      expect(widthOf(line, block.size)).toBeLessThanOrEqual(TEXT_WIDTH);
    }
  });

  it.each([
    ["một từ quá dài", "W".repeat(120)],
    ["quá nhiều từ", "khởi nghiệp ".repeat(60)],
  ])("%s: cắt bớt, có dấu ba chấm và không tràn khung", (_name, text) => {
    const block = fitText(text, style, 2);
    expect(block.lines.length).toBeLessThanOrEqual(2);
    expect(block.lines.at(-1)).toMatch(/…$/);
    // Lề mỗi bên còn dư so với TEXT_WIDTH nên dấu ba chấm vẫn nằm trong khung.
    for (const line of block.lines) expect(widthOf(line, block.size)).toBeLessThan(TEXT_WIDTH + 40);
  });
});
