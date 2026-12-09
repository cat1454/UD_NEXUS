import { describe, expect, it } from "vitest";

import { detectPersonalInfo } from "./personal-info";
import {
  STATEMENT_MAX_LENGTH,
  STATEMENT_MIN_LENGTH,
  dropStatementSchema,
  filterStatement,
} from "./statement-filter";
import { codePointLength, foldForComparison, normalizeStatement } from "./text";

// Mỗi quy tắc của Cổng lọc có ca bị loại kèm lý do và ca hợp lệ gần biên (tiêu chí T-036, TC-01).

const PROMPT =
  "Làm thế nào để sinh viên năm nhất ở Đà Nẵng tìm được nhà trọ an toàn, giá hợp lý và gần trường trong tuần đầu nhập học?";

const GOOD =
  "Mình nghĩ nên có bản đồ nhà trọ do chính sinh viên khóa trên đánh giá, kèm điểm an toàn khu vực.";

function run(statement: string, otherStatements: readonly string[] = []) {
  return filterStatement({ statement, promptSnapshot: PROMPT, otherStatements });
}

describe("filterStatement · hợp lệ", () => {
  it("nhận định đủ dài, nội dung riêng thì ACCEPTED, không lý do", () => {
    expect(run(GOOD)).toMatchObject({ status: "ACCEPTED", reasons: [], personalInfo: [] });
  });

  it("trả nhận định đã chuẩn hóa để lưu", () => {
    expect(run(`  ${GOOD.replace(" ", "\n\t ")}  `).statement).toBe(GOOD);
  });
});

describe("filterStatement · TOO_SHORT", () => {
  const base = "Ý tưởng: bản đồ nhà trọ do sinh viên chấm."; // 42 ký tự

  it.each([
    ["30 ký tự (TC-01)", "Nên làm bản đồ nhà trọ an toàn"],
    ["chuỗi rỗng", ""],
    ["chỉ khoảng trắng", "     \n\t  "],
    ["39 ký tự", "a".repeat(0) + "Nên có bản đồ nhà trọ do sinh viên chấm"],
  ])("loại %s", (_name, statement) => {
    expect(codePointLength(normalizeStatement(statement))).toBeLessThan(STATEMENT_MIN_LENGTH);
    expect(run(statement).reasons).toContain("TOO_SHORT");
  });

  it("đúng 40 ký tự thì không bị TOO_SHORT", () => {
    const exact = base.slice(0, STATEMENT_MIN_LENGTH);
    expect(codePointLength(exact)).toBe(STATEMENT_MIN_LENGTH);
    expect(run(exact).reasons).not.toContain("TOO_SHORT");
  });

  it("không tính khoảng trắng thừa và ký tự vô hình để độn độ dài", () => {
    const padded = `Nên có bản đồ nhà trọ${"\u200B".repeat(30)}      ${" ".repeat(20)}an toàn`;
    expect(run(padded).reasons).toContain("TOO_SHORT");
  });

  it("đếm theo code point NFC: chữ có dấu dạng tổ hợp không được tính gấp đôi", () => {
    const decomposed = "Ý tưởng hay ở đây là bản đồ nhà trọ".normalize("NFD");
    expect(decomposed.length).toBeGreaterThanOrEqual(STATEMENT_MIN_LENGTH);
    expect(run(decomposed).reasons).toContain("TOO_SHORT");
  });
});

describe("filterStatement · DUPLICATE", () => {
  it("trùng nhận định khác trong phiên (bỏ qua hoa thường, dấu, dấu câu)", () => {
    const other = GOOD.toUpperCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/,/g, " ;");
    expect(run(GOOD, [other]).reasons).toEqual(["DUPLICATE"]);
  });

  it("chỉ giống một phần nhận định khác thì không bị DUPLICATE", () => {
    expect(run(GOOD, [`${GOOD} Thêm ý: có nhóm hỗ trợ đi xem phòng.`]).reasons).toEqual([]);
  });

  it.each([
    ["một ký tự lặp 10 lần", `${GOOD} hayyyyyyyyyy`],
    ["chuỗi dấu chấm than", `${GOOD} !!!!!!!!!!`],
    ["vài từ lặp đi lặp lại", "rất hay rất hay rất hay rất hay rất hay rất hay rất hay"],
    ["cụm 2 ký tự lặp liền", "hahahahahahahahahahahahahahahahahahahaha"],
    ["cụm 2 ký tự lặp liền, không phải tiếng cười", "abababababababababababababababababababab"],
    ["cụm 4 ký tự lặp 5 lần trong câu", `${GOOD} hihahihahihahihahiha`],
    ["một từ vô nghĩa đủ 40 ký tự", "qwertyuiopasdfghjklzxcvbnmqwertyuiopasdfg"],
    ["hai từ vô nghĩa đủ 40 ký tự", "qwertyuiopasdfghjkl zxcvbnmqwertyuiopasdf"],
  ])("nội dung độn: %s", (_name, statement) => {
    expect(run(statement).reasons).toContain("DUPLICATE");
  });

  it("ký tự lặp 9 lần và câu tiếng Việt có từ lặp tự nhiên vẫn hợp lệ", () => {
    const natural =
      "Mình thấy sinh viên cần thông tin thật về nhà trọ, và thông tin đó cần sinh viên khóa trên chia sẻ thật lòng.";
    expect(run(natural).reasons).toEqual([]);
    expect(run(`${GOOD} hayyyyyyyyy`).reasons).toEqual([]);
  });

  it("câu ngắn ít từ chỉ bị TOO_SHORT, không bị tính thêm là độn", () => {
    expect(run("Mình thích").reasons).toEqual(["TOO_SHORT"]);
  });

  it("cụm lặp 4 lần và từ láy tự nhiên vẫn hợp lệ", () => {
    expect(run(`${GOOD} hahahaha`).reasons).toEqual([]);
    expect(run(`${GOOD} Nhóm mình hì hục làm, lâu lâu lại cười hihi.`).reasons).toEqual([]);
  });
});

describe("filterStatement · COPIED_PROMPT", () => {
  it.each([
    ["chép nguyên đề", PROMPT],
    [
      "chép đề, bỏ dấu và đổi hoa thường",
      PROMPT.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase(),
    ],
    [
      "chép một đoạn dài của đề",
      "sinh viên năm nhất ở Đà Nẵng tìm được nhà trọ an toàn, giá hợp lý",
    ],
    ["chép đề rồi thêm vài chữ", `${PROMPT} Mình đồng ý.`],
  ])("loại %s", (_name, statement) => {
    expect(run(statement).reasons).toContain("COPIED_PROMPT");
  });

  it("trích ngắn đề bài trong câu của mình vẫn hợp lệ", () => {
    const own =
      "Về chuyện nhà trọ an toàn, mình đề xuất lập nhóm khóa trên dẫn tân sinh viên đi xem phòng cuối tuần.";
    expect(run(own).reasons).toEqual([]);
  });

  it("đề bài rỗng thì không xét chép đề", () => {
    expect(filterStatement({ statement: GOOD, promptSnapshot: "" }).reasons).toEqual([]);
  });
});

describe("filterStatement · INAPPROPRIATE", () => {
  it.each([
    ["từ có dấu", `${GOOD} Đéo ai làm vậy.`],
    ["viết hoa", `${GOOD} ĐỊT.`],
    ["chèn dấu chấm giữa chữ", `${GOOD} đ.ị.t`],
    ["viết tắt không dấu", `${GOOD} vcl thật.`],
    ["viết tắt chèn dấu câu", `${GOOD} v.c.l`],
    ["cụm từ", `${GOOD} Đứa nào nghĩ khác là óc chó.`],
    ["tiếng Anh", `${GOOD} Fucking great.`],
  ])("loại %s", (_name, statement) => {
    expect(run(statement).reasons).toContain("INAPPROPRIATE");
  });

  it.each([
    [
      "từ thường trùng dạng bỏ dấu của từ cấm",
      "Nhà trọ lớn thì nên đeo khẩu trang khi dọn, tránh bụi bẩn và dị ứng.",
    ],
    [
      "từ chứa chuỗi con giống từ cấm",
      "Lớp class hướng dẫn assessment nhà trọ cho sinh viên Scunthorpe nhé.",
    ],
    [
      "chữ chó đứng riêng",
      "Nhiều nhà trọ cấm nuôi chó mèo, nên có bộ lọc tiêu chí này trên bản đồ.",
    ],
    [
      "DM là nhắn riêng",
      "Nên có kênh hỏi đáp chung thay vì DM riêng từng chủ trọ để tránh lừa đảo.",
    ],
  ])("không bắt nhầm: %s", (_name, statement) => {
    expect(run(statement).reasons).not.toContain("INAPPROPRIATE");
  });
});

describe("filterStatement · PERSONAL_INFO", () => {
  it.each([
    ["SĐT di động liền", `${GOOD} Gọi 0905123456.`],
    ["SĐT có dấu cách (TC-01)", `${GOOD} Gọi 0905 123 456.`],
    ["SĐT có dấu chấm", `${GOOD} Gọi 0905.123.456`],
    ["SĐT +84", `${GOOD} Gọi +84 905 123 456`],
    ["SĐT 84 liền", `${GOOD} Zalo 84905123456`],
    ["SĐT cố định 11 số", `${GOOD} Gọi 02363 123 456`],
    ["email", `${GOOD} Mail a.nguyen@dut.udn.vn`],
    ["liên kết https", `${GOOD} https://example.com/a`],
    ["liên kết www", `${GOOD} www.example.com`],
    ["tên miền trần có đường dẫn", `${GOOD} fb.com/nguyenvana`],
    ["tên miền viết hoa", `${GOOD} ZALO.ME/123`],
    ["tên tài khoản", `${GOOD} Theo dõi @nguyenvana nhé`],
  ])("loại %s", (_name, statement) => {
    expect(run(statement).reasons).toContain("PERSONAL_INFO");
  });

  it.each([
    [
      "năm và số tiền",
      "Giá trọ năm 2026 khoảng 1.500.000 đến 2.000.000 đồng, cần minh bạch hơn cho sinh viên.",
    ],
    [
      "dãy số dài hơn SĐT",
      "Mã hồ sơ 090512345678 chỉ là ví dụ dài hơn số điện thoại, không phải liên hệ.",
    ],
    ["SĐT thiếu số", "Gọi 090512345 không đủ số nên không phải số điện thoại hợp lệ đâu nhé bạn."],
    [
      "tên công nghệ dạng tên miền",
      "Nên làm web bằng Node.js, ASP.NET hoặc Socket.IO để cập nhật phòng trống.",
    ],
    ["viết tắt v.v.", "Cần lọc theo giá, khoảng cách, an ninh, v.v. để sinh viên chọn nhanh hơn."],
  ])("không bắt nhầm: %s", (_name, statement) => {
    expect(run(statement).reasons).not.toContain("PERSONAL_INFO");
  });

  it("trả vị trí đoạn bị đánh dấu trên nhận định đã chuẩn hóa", () => {
    const result = run(`${GOOD}   Gọi 0905 123 456 hoặc a@b.vn`);
    expect(
      result.personalInfo.map((m) => [m.kind, result.statement.slice(m.start, m.end)]),
    ).toEqual([
      ["PHONE", "0905 123 456"],
      ["EMAIL", "a@b.vn"],
    ]);
  });

  it("liên kết chứa @ ở đường dẫn chỉ tính một đoạn LINK", () => {
    expect(detectPersonalInfo("xem https://fb.com/@ten.ban nhé").map((m) => m.kind)).toEqual([
      "LINK",
    ]);
  });

  it("email không bị tính thêm thành liên kết hay tên tài khoản", () => {
    expect(detectPersonalInfo("liên hệ ten.minh@gmail.com").map((m) => m.kind)).toEqual(["EMAIL"]);
  });
});

describe("detectPersonalInfo · điểm biên SĐT", () => {
  it.each([
    ["tách từng chữ số", "gọi 0 9 0 5 1 2 3 4 5 6 nhé"],
    ["tách từng chữ số, số cố định", "gọi 0 2 3 6 3 1 2 3 4 5 6 nhé"],
    ["+84 nhóm 2-3-4", "gọi +84 90 512 3456 nhé"],
    ["gạch nối", "gọi 0905-123-456 nhé"],
    ["chữ số toàn khổ", "gọi ０９０５１２３４５６ nhé"],
    ["toàn khổ có khoảng trắng U+3000", "gọi ０９０５\u3000１２３\u3000４５６ nhé"],
    ["nhóm lẻ để lách lọc", "gọi 0905 123 45 6 nhé"],
    ["tab và dấu cách cùng là khoảng trắng", "gọi 0905\t123 456 nhé"],
    ["số sát chữ số lẻ phía sau dấu cách", "gọi 0905123456 7 nhé"],
    ["tách cặp 2 số bằng khoảng trắng", "gọi 09 05 12 34 56 nhé"],
    ["tách cặp 2 số bằng dấu chấm", "gọi 09.05.12.34.56 nhé"],
    ["tách cặp 2 số bằng gạch nối", "gọi 09-05-12-34-56 nhé"],
    ["+84 trong ngoặc", "gọi (+84) 905 123 456 nhé"],
    ["+84 trong ngoặc, viết liền", "gọi (+84)905123456 nhé"],
    ["mã mạng trong ngoặc", "gọi (0905) 123 456 nhé"],
    ["mã vùng số cố định trong ngoặc", "gọi (028) 3822 1234 nhé"],
  ])("bắt %s", (_name, text) => {
    expect(detectPersonalInfo(text).map((m) => m.kind)).toEqual(["PHONE"]);
  });

  it.each([
    ["ngày giờ dd-mm-yyyy hh", "Hạn nộp 05-12-2024 09:00 tại phòng A"],
    ["ngày giờ dd.mm.yyyy hh.mm", "Họp 01.09.2024 08.30 ở hội trường"],
    ["số phiên bản", "Dùng bản v0.12.345.6789 cho ổn định"],
    ["trộn dấu tách", "Mã 090-512 3456 không phải số liên hệ"],
    ["nhóm đầu quá ngắn", "Mã 09 0512 3456 không phải số liên hệ"],
    ["cặp 2 số không mở đầu bằng mã mạng di động", "Mã 01 23 45 67 89 không phải số liên hệ"],
    ["ngày trong ngoặc", "Họp (05) 12 2024 tại phòng A"],
  ])("không bắt %s", (_name, text) => {
    expect(detectPersonalInfo(text).filter((m) => m.kind === "PHONE")).toEqual([]);
  });

  it("số lẻ sau SĐT di động không bị gộp vào đoạn đánh dấu", () => {
    const text = "gọi 0905123456 7 lần";
    const [match] = detectPersonalInfo(text);
    expect(text.slice(match?.start, match?.end)).toBe("0905123456");
  });

  it("đánh dấu cả ngoặc quanh mã", () => {
    const text = "gọi (+84) 905 123 456 nhé";
    const [match] = detectPersonalInfo(text);
    expect(text.slice(match?.start, match?.end)).toBe("(+84) 905 123 456");
  });

  it("vị trí đánh dấu chữ số toàn khổ khớp nhận định gốc", () => {
    const text = "gọi ０９０５１２３４５６ nhé";
    const [match] = detectPersonalInfo(text);
    expect(text.slice(match?.start, match?.end)).toBe("０９０５１２３４５６");
  });
});

describe("detectPersonalInfo · điểm biên liên kết", () => {
  it.each([
    ["tên công nghệ .io", "Dùng Spring.io và Socket.IO cho thông báo"],
    ["tên công nghệ .dev, .app", "Triển khai bằng Expo.dev hoặc Vercel.app"],
    ["Java.Net", "Tham khảo Java.Net cho phần mạng"],
    ["thiếu khoảng trắng sau dấu chấm", "Xin chào mọi người kỳ.Co gắng lên nhé"],
    ["chữ có dấu dính tên miền mạnh", "Học từ xa cũng được, miễn đủ.Online hay offline đều ổn"],
    [".be, .in, .gle không có đường dẫn", "Mình thích trang.be và log.in, cả goo.gle"],
  ])("không bắt %s", (_name, text) => {
    expect(detectPersonalInfo(text)).toEqual([]);
  });

  it.each([
    ["tên miền mạnh trần", "vào abc-tro.vn xem"],
    ["tên miền yếu có đường dẫn", "nhắn zalo.me/0905123456 nhé"],
    ["rút gọn có đường dẫn", "xem bit.ly/tro-dn nhé"],
    ["youtu.be có đường dẫn", "xem youtu.be/abc123 nhé"],
    ["forms.gle có đường dẫn", "điền forms.gle/abc123 nhé"],
    ["lnkd.in có đường dẫn", "xem lnkd.in/abc123 nhé"],
    ["tên miền toàn khổ", "vào ａｂｃ．ｃｏｍ xem"],
  ])("bắt %s", (_name, text) => {
    expect(detectPersonalInfo(text).map((m) => m.kind)).toEqual(["LINK"]);
  });
});

describe("filterStatement · điểm biên ngôn từ và ký tự độn", () => {
  it("chữ toàn khổ không lọt lọc ngôn từ", () => {
    expect(run(`${GOOD} ｆｕｃｋ`).reasons).toContain("INAPPROPRIATE");
  });

  it("CMM/CMMI không bị coi là ngôn từ vi phạm", () => {
    const statement = "Quy trình chủ trọ nên theo chuẩn CMM hoặc CMMI cấp 2 để minh bạch hợp đồng.";
    expect(run(statement).reasons).not.toContain("INAPPROPRIATE");
  });

  it.each([
    ["Hangul filler", "\u3164"],
    ["Braille trống", "\u2800"],
    ["điều khiển hướng chữ", "\u202E"],
    ["word joiner", "\u2060"],
    ["dấu tổ hợp mồ côi", " \u0301"],
  ])("ký tự độn %s không được tính vào độ dài", (_name, pad) => {
    const short = "Bản đồ nhà trọ do sinh viên chấm."; // 33 ký tự
    expect(run(short + pad.repeat(20)).reasons).toContain("TOO_SHORT");
  });

  it("giới hạn dấu tổ hợp chồng lên một chữ ở 2", () => {
    expect(normalizeStatement("x\u0301\u0302\u0303\u0304\u0305y")).toBe("x\u0301\u0302y");
  });

  it("giữ ZWJ trong chuỗi emoji, bỏ ZWJ đứng giữa chữ", () => {
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    expect(normalizeStatement(`gia đình ${family}`)).toBe(`gia đình ${family}`);
    expect(normalizeStatement("nh\u200Dà tr\u200Dọ")).toBe("nhà trọ");
  });

  it("giữ dấu tiếng Việt viết dạng tổ hợp", () => {
    expect(normalizeStatement("Đa\u0300 Na\u0306\u0303ng")).toBe("Đà Nẵng");
  });
});

describe("filterStatement · nhiều lý do", () => {
  it("trả đủ lý do theo thứ tự cố định, không trùng", () => {
    const result = run("vcl 0905123456 vcl", ["VCL 0905123456 VCL"]);
    expect(result.status).toBe("REJECTED");
    expect(result.reasons).toEqual(["TOO_SHORT", "DUPLICATE", "INAPPROPRIATE", "PERSONAL_INFO"]);
  });
});

describe("dropStatementSchema", () => {
  it("chấp nhận đúng 250 ký tự sau chuẩn hóa, kể cả khi bản gốc dài hơn vì khoảng trắng", () => {
    const text = `  ${"á".repeat(STATEMENT_MAX_LENGTH)}  `;
    expect(dropStatementSchema.parse(text)).toBe("á".repeat(STATEMENT_MAX_LENGTH));
  });

  it("đếm emoji là 1 ký tự như CSDL, không phải 2 đơn vị UTF-16", () => {
    expect(dropStatementSchema.safeParse("😀".repeat(STATEMENT_MAX_LENGTH)).success).toBe(true);
  });

  it("từ chối 251 ký tự", () => {
    expect(dropStatementSchema.safeParse("a".repeat(STATEMENT_MAX_LENGTH + 1)).success).toBe(false);
  });

  it("nhận định ngắn vẫn qua lược đồ để lưu với lý do TOO_SHORT", () => {
    expect(dropStatementSchema.parse("ngắn")).toBe("ngắn");
  });
});

describe("foldForComparison", () => {
  it("bỏ dấu, đ → d, dấu câu thành khoảng trắng", () => {
    expect(foldForComparison("  Đà Nẵng, ĐẸP!  ")).toBe("da nang dep");
  });
});
