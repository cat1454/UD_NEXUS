// Ảnh Chứng nhận thành tích (N10, T-118). Kết xuất bằng resvg với đúng hai tệp phông Be Vietnam Pro đi
// kèm, không dùng phông hệ thống: image Docker không cài phông nào nên chữ có dấu sẽ thành ô trống.
import { createRequire } from "node:module";

import { Resvg, type ResvgRenderOptions } from "@resvg/resvg-js";

const FONT_PACKAGE = "@expo-google-fonts/be-vietnam-pro";
const FONT_FAMILY = "Be Vietnam Pro";
const require = createRequire(import.meta.url);
export const FONT_OPTIONS: ResvgRenderOptions["font"] = {
  loadSystemFonts: false,
  defaultFontFamily: FONT_FAMILY,
  fontFiles: [
    require.resolve(`${FONT_PACKAGE}/400Regular/BeVietnamPro_400Regular.ttf`),
    require.resolve(`${FONT_PACKAGE}/700Bold/BeVietnamPro_700Bold.ttf`),
  ],
};

// Khổ A4 ngang; ảnh xuất rộng gấp đôi khung vẽ để in vẫn nét.
const WIDTH = 1000;
const HEIGHT = 707;
const OUTPUT_WIDTH = 2000;
export const TEXT_WIDTH = 820;
const LINE_HEIGHT = 1.3;
const MIN_FONT_SIZE = 16;
const MEASURE_SIZE = 100;
/** Khoảng trắng giữa hai từ (em), lấy dư một chút so với phông. */
const SPACE_WIDTH = 0.3;
/** Số ký tự chắc chắn vừa một dòng ở cỡ nhỏ nhất, kể cả khi toàn chữ rộng như "W". */
const MAX_TRUNCATED_CHARS = 48;
const ELLIPSIS = "…";

// Cùng giá trị với apps/web/app/tokens.css.
const COLOR = {
  primary: "#0155ae",
  primarySubtle: "#eaf3fd",
  text: "#0f172a",
  muted: "#475569",
  border: "#cbd5e1",
} as const;

export interface CertificateData {
  readonly teamName: string;
  readonly awardTitle: string;
  readonly competitionTitle: string;
  readonly organizerName: string;
  readonly universities: readonly string[];
  readonly publishedAt: Date;
}

interface TextStyle {
  readonly size: number;
  readonly bold?: boolean;
  readonly color?: string;
}

interface TextBlock extends TextStyle {
  readonly lines: readonly string[];
}

const XML_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

/** Ghép dấu về một mã (NFC) để phông có sẵn chữ; bỏ ký tự điều khiển vì SVG không nhận. */
function cleanText(value: string): string {
  return value.normalize("NFC").replace(/\p{C}/gu, " ").replace(/\s+/gu, " ").trim();
}

function textElement(line: string, y: number, { size, bold, color }: TextStyle): string {
  const escaped = line.replace(/[&<>"]/g, (char) => XML_ESCAPES[char]!);
  return `<text x="${WIDTH / 2}" y="${y}" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="${size}" font-weight="${bold ? 700 : 400}" fill="${color ?? COLOR.text}">${escaped}</text>`;
}

const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">${body}</svg>`;

/** Bề rộng một từ hoặc một dòng theo đơn vị em. Mỗi lần đo phải nạp lại phông nên chỉ đo một lần rồi nhân với cỡ chữ. */
function wordWidth(word: string, bold: boolean): number {
  const element = textElement(word, HEIGHT / 2, { size: MEASURE_SIZE, bold });
  const box = new Resvg(svg(element), { font: FONT_OPTIONS }).getBBox();
  return (box?.width ?? 0) / MEASURE_SIZE;
}

interface Word {
  readonly text: string;
  readonly width: number;
}

/** Xuống dòng theo từ với bề rộng tối đa tính bằng em. */
function wrap(words: readonly Word[], maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  let width = 0;
  for (const word of words) {
    const joined = width + SPACE_WIDTH + word.width;
    if (line !== "" && joined <= maxWidth) {
      line += ` ${word.text}`;
      width = joined;
      continue;
    }
    if (line !== "") lines.push(line);
    line = word.text;
    width = word.width;
  }
  return [...lines, line];
}

/** Thu nhỏ cỡ chữ tới khi vừa; cỡ nhỏ nhất vẫn không vừa thì cắt bớt và thêm dấu ba chấm. */
export function fitText(value: string, style: TextStyle, maxLines: number): TextBlock {
  const words = cleanText(value)
    .split(" ")
    .map((text) => ({ text, width: wordWidth(text, style.bold ?? false) }));
  const longest = Math.max(...words.map(({ width }) => width));
  for (let size = style.size; size >= MIN_FONT_SIZE; size -= 2) {
    const maxWidth = TEXT_WIDTH / size;
    const lines = wrap(words, maxWidth);
    if (longest <= maxWidth && lines.length <= maxLines) return { ...style, size, lines };
  }
  const maxWidth = TEXT_WIDTH / MIN_FONT_SIZE;
  const lines = wrap(words, maxWidth)
    .slice(0, maxLines)
    .map((line) =>
      wordWidth(line, style.bold ?? false) > maxWidth
        ? [...line].slice(0, MAX_TRUNCATED_CHARS).join("")
        : line,
    );
  return {
    ...style,
    size: MIN_FONT_SIZE,
    lines: lines.map((line, index) => (index === lines.length - 1 ? line + ELLIPSIS : line)),
  };
}

const blockHeight = ({ lines, size }: TextBlock) => lines.length * size * LINE_HEIGHT;

const formatDate = (date: Date) =>
  new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);

/** Dựng ảnh PNG 2000 × 1414 từ dữ liệu đã công bố. */
export function renderCertificatePng(data: CertificateData): Uint8Array<ArrayBuffer> {
  const muted = { size: 20, color: COLOR.muted };
  // Mỗi khối kèm khoảng cách phía trên; cả cụm được canh giữa theo chiều dọc của khung.
  const blocks: readonly (readonly [gap: number, block: TextBlock])[] = [
    [0, fitText(data.organizerName, { ...muted, size: 22 }, 2)],
    [18, fitText("Chứng nhận thành tích", { size: 50, bold: true, color: COLOR.primary }, 1)],
    [26, fitText("Trao cho đội", muted, 1)],
    [4, fitText(data.teamName, { size: 46, bold: true }, 2)],
    ...(data.universities.length === 0
      ? []
      : [[4, fitText(data.universities.join(" · "), muted, 2)] as const]),
    [26, fitText(data.awardTitle, { size: 36, bold: true, color: COLOR.primary }, 2)],
    [6, fitText(data.competitionTitle, { size: 26 }, 3)],
  ];
  const height = blocks.reduce((sum, [gap, block]) => sum + gap + blockHeight(block), 0);

  let top = Math.max(60, (HEIGHT - 50 - height) / 2);
  const texts: string[] = [];
  for (const [gap, block] of blocks) {
    top += gap;
    block.lines.forEach((line, index) => {
      texts.push(textElement(line, top + block.size * (1 + index * LINE_HEIGHT), block));
    });
    top += blockHeight(block);
  }

  const image = new Resvg(
    svg(
      [
        `<rect width="${WIDTH}" height="${HEIGHT}" fill="${COLOR.primarySubtle}"/>`,
        `<rect x="24" y="24" width="${WIDTH - 48}" height="${HEIGHT - 48}" rx="8" fill="#ffffff" stroke="${COLOR.primary}" stroke-width="3"/>`,
        ...texts,
        `<line x1="380" x2="620" y1="${HEIGHT - 82}" y2="${HEIGHT - 82}" stroke="${COLOR.border}"/>`,
        textElement(
          `Công bố ngày ${formatDate(data.publishedAt)} · Cấp trên hệ thống UD_NEXUS`,
          HEIGHT - 52,
          { ...muted, size: 16 },
        ),
      ].join(""),
    ),
    { font: FONT_OPTIONS, fitTo: { mode: "width", value: OUTPUT_WIDTH } },
  ).render();
  return new Uint8Array(image.asPng());
}
