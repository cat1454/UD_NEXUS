// Cuộc thi mẫu cho máy cá nhân và staging (T-121). Chỉ seed khi SEED_DEMO_COMPETITIONS=true và đã bật
// SEED_DEMO_ACCOUNTS=true, vì đơn vị tổ chức, giám khảo và đội cần tài khoản mẫu. Không seed vào production.
//
// Phủ đủ trạng thái để thử giao diện và luồng nghiệp vụ: bản nháp, đang mở đăng ký, đang nộp bài, đang chấm,
// đã xếp giải chờ công bố và đã công bố kết quả. Mọi mốc thời gian tính theo ngày lệch so với lúc chạy seed
// (giờ Việt Nam), nên chạy lại bất cứ lúc nào thì cuộc thi "đang mở" vẫn còn hạn đăng ký.
//
// Cấu trúc vòng thi, tiêu chí chấm và cơ cấu giải lấy mẫu từ các cuộc thi sinh viên có thật, ghi ở
// `references` của từng cuộc thi. Tên cuộc thi, đơn vị, đội, đề tài và người đều là dữ liệu giả: không dùng
// thông tin cá nhân của người thật. Email dùng tiền tố "seed." như tài khoản mẫu T-011.
import { type DemoAccount } from "./demo-accounts";

export const COMPETITION_TEMPLATES = [
  "HACKATHON_48H",
  "STARTUP_3_ROUNDS",
  "DIGITAL_TRANSFORMATION",
] as const;
export const COMPETITION_STATUSES = [
  "DRAFT",
  "PUBLISHED",
  "JUDGING",
  "RESULTS_STAGED",
  "RESULTS_PUBLISHED",
  "ARCHIVED",
] as const;
export const ROUND_STATUSES = ["UPCOMING", "OPEN", "CLOSED", "JUDGING", "DONE"] as const;
export const TEAM_NEEDED_AXES = [
  "TECH_DATA",
  "BUSINESS_MODEL",
  "PEOPLE_EXPERIENCE",
  "OPERATIONS_POLICY",
] as const;
export const RESULT_OUTCOMES = ["AWARDED", "ADVANCED", "ELIMINATED"] as const;
/** Tiến độ chấm của một giám khảo với một bài: chưa mở phiếu, đang chấm dở, đã khóa phiếu. */
export const JUDGING_PROGRESS = ["ASSIGNED", "IN_PROGRESS", "LOCKED"] as const;
export const ORGANIZER_UNIT_TYPES = ["CLUB", "YOUTH_UNION", "FACULTY", "UNIVERSITY"] as const;

export type CompetitionTemplate = (typeof COMPETITION_TEMPLATES)[number];
export type CompetitionStatus = (typeof COMPETITION_STATUSES)[number];
export type RoundStatus = (typeof ROUND_STATUSES)[number];
export type TeamNeededAxis = (typeof TEAM_NEEDED_AXES)[number];
export type ResultOutcome = (typeof RESULT_OUTCOMES)[number];
export type JudgingProgress = (typeof JUDGING_PROGRESS)[number];
export type OrganizerUnitType = (typeof ORGANIZER_UNIT_TYPES)[number];
/**
 * Hạng huy chương của giải, theo đề xuất trường `medal` cho trang chủ khách (PR #358).
 * Schema chưa có cột này nên seed chưa ghi vào CSDL; giữ ở đây để nối vào khi backend thêm cột.
 */
export type Medal = "GOLD" | "SILVER" | "BRONZE";

/** Mốc thời gian: số ngày lệch so với hôm nay (giờ Việt Nam) và giờ trong ngày, mặc định 20:00. */
export interface DemoMoment {
  readonly day: number;
  readonly hour?: number;
}

export interface DemoReference {
  readonly title: string;
  readonly url: string;
  /** Phần nào của cuộc thi mẫu lấy theo nguồn này. */
  readonly usedFor: string;
}

export interface DemoOrganizerUnit {
  readonly key: string;
  readonly universityCode: string;
  readonly name: string;
  readonly unitType: OrganizerUnitType;
}

export interface DemoCriterion {
  readonly name: string;
  readonly description: string;
}

export interface DemoTeam {
  readonly key: string;
  readonly name: string;
  /** `key` tài khoản; người đầu tiên là trưởng nhóm. */
  readonly members: readonly string[];
  readonly status: "RECRUITING" | "ELIGIBLE" | "WITHDRAWN";
  readonly neededAxis?: TeamNeededAxis;
  readonly projectTitle: string;
  readonly projectSummary: string;
}

export interface DemoEntry {
  readonly team: string;
  /** Điểm trung bình mục tiêu thang 1–10; điểm từng tiêu chí dao động quanh giá trị này. */
  readonly score: number;
  /** Tiến độ chấm theo `key` giám khảo; mặc định LOCKED. Chỉ dùng cho vòng đang chấm. */
  readonly progress?: Readonly<Record<string, JudgingProgress>>;
  readonly outcome?: ResultOutcome;
  readonly awardTitle?: string;
  readonly medal?: Medal;
  readonly publicSummary?: string;
}

export interface DemoRound {
  readonly name: string;
  readonly status: RoundStatus;
  readonly opensAt: DemoMoment;
  readonly submissionDeadline: DemoMoment;
  readonly judgingDeadline: DemoMoment;
  /** Số buổi cố vấn mỗi đội; có giá trị thì bật cố vấn cho vòng. */
  readonly mentorSessionsPerTeam?: number;
  /** Giờ hẹn công bố kết quả. */
  readonly resultsPublishAt?: DemoMoment;
  /** STAGED: đã xếp giải, chờ công bố. PUBLISHED: đã công bố đúng `resultsPublishAt`. */
  readonly results?: "STAGED" | "PUBLISHED";
  /** Bài đã nộp và phiếu chấm; giám khảo cùng trường với thành viên đội không được phân bài (QT9). */
  readonly entries?: readonly DemoEntry[];
}

export interface DemoCompetition {
  readonly slug: string;
  readonly title: string;
  readonly template: CompetitionTemplate;
  readonly status: CompetitionStatus;
  readonly field: string | null;
  readonly organizerUnit: string;
  readonly registrationDeadline: DemoMoment;
  readonly minTeamSize: number;
  readonly maxTeamSize: number;
  readonly minUniversities: number;
  readonly eligibilitySummary: string;
  readonly prizeStructure: string;
  readonly dropPrompt?: string;
  readonly dropPromptQuestions?: readonly string[];
  /** Tài khoản nhận lời mời Giám khảo (JUDGE) đã chấp nhận. */
  readonly judges: readonly string[];
  /** Tài khoản nhận lời mời Cố vấn (MENTOR) đã chấp nhận. */
  readonly mentors: readonly string[];
  /** 3–5 tiêu chí theo thứ tự ưu tiên phá hòa (QT9). */
  readonly rubric: readonly DemoCriterion[];
  readonly rounds: readonly DemoRound[];
  readonly teams: readonly DemoTeam[];
  readonly references: readonly DemoReference[];
}

const ADMIN_KEY = "admin";
/** Tài khoản BTC mẫu (T-011) làm đầu mối và LEAD của mọi đơn vị tổ chức mẫu. */
export const DEMO_ORGANIZER_KEY = "btc";

function student(
  key: string,
  fullName: string,
  universityCode: string,
  domain: string,
  studentCode: string,
): DemoAccount {
  return {
    key,
    persona: "STUDENT",
    email: `seed.${key}@${domain}`,
    fullName,
    providerSubject: `seed:${key}`,
    systemRole: "STUDENT",
    universityCode,
    studentCode,
    verificationStatus: "DOMAIN_VERIFIED",
    accountStatus: "ACTIVE",
  };
}

function judge(key: string, fullName: string, universityCode: string, email: string): DemoAccount {
  return {
    key,
    persona: "JUDGE",
    email,
    fullName,
    providerSubject: `seed:${key}`,
    systemRole: "STAFF",
    universityCode,
    verificationStatus: "MANUALLY_VERIFIED",
    verifiedByKey: ADMIN_KEY,
    accountStatus: "ACTIVE",
  };
}

/** Tài khoản bổ sung cho cuộc thi mẫu: hai giám khảo và sinh viên của đủ 9 trường. Tên là tên giả. */
export const DEMO_COMPETITION_ACCOUNTS: readonly DemoAccount[] = [
  judge("gk-kinh-te", "Giám khảo Kinh tế Mẫu", "DUE", "seed.giamkhao.kinhte@due.edu.vn"),
  judge("gk-y-duoc", "Giám khảo Y Dược Mẫu", "SMP", "seed.giamkhao.yduoc@smp.udn.vn"),
  student("sv01", "Trần Gia Bảo", "DUT", "sv1.dut.udn.vn", "102230101"),
  student("sv02", "Lê Thảo Vy", "DUE", "due.udn.vn", "231121010201"),
  student("sv03", "Phạm Quang Huy", "VKU", "vku.udn.vn", "23IT103"),
  student("sv04", "Nguyễn Khánh Linh", "UED", "ued.udn.vn", "3180123104"),
  student("sv05", "Võ Đức Thịnh", "UTE", "sv.ute.udn.vn", "2251220105"),
  student("sv06", "Hoàng Minh Châu", "UFLS", "sv.ufl.udn.vn", "414230106"),
  student("sv07", "Đặng Thu Hà", "SMP", "sv.smp.udn.vn", "SMP230107"),
  student("sv08", "Bùi Tuấn Kiệt", "VNUK", "vnuk.edu.vn", "VNUK230108"),
  student("sv09", "Huỳnh Bảo Trâm", "UDCK", "sv.kontum.udn.vn", "KT230109"),
  student("sv10", "Ngô Hải Đăng", "DUT", "sv1.dut.udn.vn", "102230110"),
  student("sv11", "Đỗ Phương Nhi", "DUE", "due.udn.vn", "231121010211"),
  student("sv12", "Phan Anh Khoa", "VKU", "vku.udn.vn", "23IT112"),
  student("sv13", "Trương Bảo Ngân", "UED", "ued.udn.vn", "3180123113"),
  student("sv14", "Lý Thành Công", "UTE", "sv.ute.udn.vn", "2251220114"),
  student("sv15", "Mai Hồng Nhung", "SMP", "sv.smp.udn.vn", "SMP230115"),
  student("sv16", "Dương Gia Huy", "DUT", "sv1.dut.udn.vn", "102230116"),
  student("sv17", "Tạ Minh Uyên", "DUE", "due.udn.vn", "231121010217"),
  student("sv18", "Châu Nhật Nam", "VKU", "vku.udn.vn", "23IT118"),
];

export const DEMO_ORGANIZER_UNITS: readonly DemoOrganizerUnit[] = [
  {
    key: "clb-cong-nghe-dut",
    universityCode: "DUT",
    name: "CLB Công nghệ Sinh viên Bách khoa (mẫu)",
    unitType: "CLUB",
  },
  {
    key: "hoi-sinh-vien-due",
    universityCode: "DUE",
    name: "Liên chi hội Sinh viên Kinh tế (mẫu)",
    unitType: "YOUTH_UNION",
  },
  {
    key: "khoa-khmt-vku",
    universityCode: "VKU",
    name: "Khoa Khoa học Máy tính (mẫu)",
    unitType: "FACULTY",
  },
  {
    key: "phong-khcn-ute",
    universityCode: "UTE",
    name: "Phòng Khoa học Công nghệ (mẫu)",
    unitType: "UNIVERSITY",
  },
];

// ---------- Nguồn tham khảo ----------

const REF_TT45: DemoReference = {
  title:
    "Thông tư 45/2020/TT-BGDĐT: Quy chế xét tặng Giải thưởng Khoa học và Công nghệ dành cho giảng viên trẻ và sinh viên",
  url: "https://caselaw.vn/van-ban-phap-luat/372383-thong-tu-so-45-2020-tt-bgddt-ngay-11-11-2020-cua-bo-truong-bo-giao-duc-va-dao-tao-ve-quy-che-xet-tang-giai-thuong-khoa-hoc-va-cong-nghe-danh-cho-giang-vien-tre-va-sinh-vien-trong-co-so-giao-duc-dai-hoc",
  usedFor:
    "Tiêu chí chấm thang 100 (6 tiêu chí), vòng sơ khảo và chung khảo, tối đa 5 sinh viên mỗi đề tài",
};
const REF_UDN_NCKH_2026: DemoReference = {
  title: "Đại học Đà Nẵng trao Giải thưởng sinh viên nghiên cứu khoa học năm học 2025–2026",
  url: "https://daibieunhandan.vn/dai-hoc-da-nang-trao-giai-thuong-sinh-vien-nghien-cuu-khoa-hoc-nam-hoc-2025-2026-10432667.html",
  usedFor:
    "Ba lĩnh vực xét giải, quy trình cấp trường → sơ khảo → chung khảo, cơ cấu giải Nhất/Nhì/Ba/Khuyến khích",
};
const REF_EUREKA_2018: DemoReference = {
  title: "Thể lệ Giải thưởng Sinh viên nghiên cứu khoa học Euréka lần thứ XX (2018)",
  url: "https://dra.ctu.edu.vn/images/upload/news/141-The-le-Eureka-2018.pdf",
  usedFor:
    "Tiêu chí chấm thang 100 (mục đích, tính mới, phương pháp, ứng dụng, trình bày), cơ cấu giải theo lĩnh vực",
};
const REF_UNIHACK_2024: DemoReference = {
  title: "Ứng dụng hỗ trợ tìm kiếm địa điểm du lịch giành Quán quân cuộc thi UniHack 2024",
  url: "https://nhandan.vn/ung-dung-ho-tro-tim-kiem-dia-diem-du-lich-gianh-quan-quan-cua-cuoc-thi-unihack-2024-post821604.html",
  usedFor:
    "Chủ đề du lịch số, top đội lập trình liên tục rồi trình bày Demo Day, giải Quán quân/Nhì/Ba/Triển vọng/Yêu thích",
};
const REF_AI_HACKATHON_2026: DemoReference = {
  title: "Gen Z Đà Nẵng chạy đua lập trình 48h, sáng tạo giải pháp AI thương mại điện tử",
  url: "https://tienphong.vn/gen-z-da-nang-chay-dua-lap-trinh-48h-sang-tao-giai-phap-ai-thuong-mai-dien-tu-post1849544.tpo",
  usedFor:
    "Thể thức 48 giờ, ba nhánh đề (vận hành, thanh toán, thương mại điện tử xuyên biên giới), ươm tạo đội vào chung kết",
};
const REF_UDN_KHOI_NGHIEP_2026: DemoReference = {
  title: "10 dự án xuất sắc của sinh viên Đà Nẵng vào chung kết thi khởi nghiệp",
  url: "https://tienphong.vn/10-du-an-xuat-sac-cua-sinh-vien-da-nang-vao-chung-ket-thi-khoi-nghiep-post1865362.tpo",
  usedFor:
    "Vòng sơ loại → cấp ĐHĐN → chung kết, tiêu chí giá trị thực tiễn, khả năng ứng dụng, tác động xã hội, cố vấn cho đội vào chung kết",
};
const REF_BK_SHARK_2026: DemoReference = {
  title: "35 đội thi tranh tài tại cuộc thi khởi nghiệp trong sinh viên BK SHARK 2026",
  url: "https://tienphong.vn/35-doi-thi-tranh-tai-tai-cuoc-thi-khoi-nghiep-trong-sinh-vien-bk-shark-2026-post1844126.tpo",
  usedFor:
    "Đội liên trường của 6 trường, cơ cấu giải Nhất/Nhì/Ba/Khuyến khích/Tiềm năng, đội xuất sắc đi tiếp lên cấp ĐHĐN",
};
const REF_UDA_STARTUP_2025: DemoReference = {
  title: "Khởi động mùa 4 cuộc thi khởi nghiệp sinh viên UDA Startup Innovation 2025",
  url: "https://vneconomy.vn/khoi-dong-mua-4-cuoc-thi-khoi-nghiep-sinh-vien-uda-startup-innovation-2025.htm",
  usedFor:
    "Ba vòng trong khoảng ba tháng, lĩnh vực kỹ thuật/thương mại/sức khỏe, ươm tạo dự án tiềm năng",
};
const REF_ICT_INNOVATION_2026: DemoReference = {
  title:
    "VKU và KOICA lan tỏa tri thức và đổi mới sáng tạo thông qua ICT Community Innovation 2026",
  url: "https://tienphong.vn/vku-va-koica-lan-toa-tri-thuc-va-doi-moi-sang-tao-thong-qua-ict-community-innovation-2026-post1859665.tpo",
  usedFor:
    "Đăng ký ý tưởng → sơ khảo → đào tạo, cố vấn → hoàn thiện → chung kết; tiêu chí tính mới, tính khả thi, giá trị ứng dụng",
};

// ---------- Bộ tiêu chí chấm (thang 1–10, trọng số gốc ghi trong mô tả) ----------

const RUBRIC_NCKH_TT45: readonly DemoCriterion[] = [
  {
    name: "Kết quả nghiên cứu",
    description:
      "Kết quả đạt mục tiêu, có giá trị khoa học hoặc thực tiễn. Trọng số gốc 40/100 theo Thông tư 45/2020.",
  },
  {
    name: "Nội dung và phương pháp nghiên cứu",
    description:
      "Nội dung phù hợp mục tiêu, phương pháp đúng và đủ tin cậy. Gộp hai tiêu chí 20 + 15/100 theo Thông tư 45/2020.",
  },
  {
    name: "Tổng quan và lý do chọn đề tài",
    description:
      "Nắm được các nghiên cứu trước, nêu rõ khoảng trống và tính cấp thiết. Trọng số gốc 10/100.",
  },
  {
    name: "Công bố khoa học",
    description:
      "Bài báo, kỷ yếu có phản biện, sáng chế hoặc giải pháp hữu ích từ kết quả đề tài. Trọng số gốc 10/100.",
  },
  {
    name: "Hình thức trình bày báo cáo",
    description: "Bố cục rõ, đúng quy cách, trích dẫn đầy đủ. Trọng số gốc 5/100.",
  },
];

const RUBRIC_EUREKA: readonly DemoCriterion[] = [
  {
    name: "Nội dung và phương pháp nghiên cứu",
    description:
      "Nội dung phù hợp, phương pháp và kết quả được xác định rõ. Trọng số gốc 30/100 (Euréka).",
  },
  {
    name: "Tính sáng tạo và tính mới",
    description: "Cách đặt và giải quyết vấn đề có điểm mới. Trọng số gốc 20/100.",
  },
  {
    name: "Khả năng ứng dụng",
    description: "Có thể áp dụng vào thực tế hoặc mở ra hướng nghiên cứu mới. Trọng số gốc 10/100.",
  },
  {
    name: "Giải pháp, kiến nghị có giá trị",
    description: "Đề xuất cụ thể, có cơ sở, dùng được cho đơn vị liên quan. Trọng số gốc 10/100.",
  },
  {
    name: "Trình bày và trích dẫn",
    description:
      "Trình bày mạch lạc, có bảng biểu minh họa, trích dẫn nguồn cụ thể. Gộp 10 + 10/100; mục đích nghiên cứu (10/100) xét chung ở tiêu chí đầu.",
  },
];

const RUBRIC_HACKATHON: readonly DemoCriterion[] = [
  {
    name: "Mức độ hoàn thiện sản phẩm",
    description: "Bản chạy thử hoạt động được trong buổi demo, luồng chính trọn vẹn.",
  },
  {
    name: "Tính sáng tạo",
    description: "Ý tưởng mới hoặc cách kết hợp công nghệ khác biệt so với giải pháp sẵn có.",
  },
  {
    name: "Tác động với bài toán của đề",
    description: "Giải quyết đúng vấn đề của nhánh đề, có người dùng và số liệu cụ thể.",
  },
  {
    name: "Trình bày và demo",
    description: "Thuyết trình rõ trong thời gian quy định, trả lời câu hỏi của giám khảo.",
  },
];

const RUBRIC_STARTUP: readonly DemoCriterion[] = [
  {
    name: "Vấn đề và nhu cầu thị trường",
    description: "Vấn đề có thật, khách hàng mục tiêu rõ, có bằng chứng khảo sát hoặc số liệu.",
  },
  {
    name: "Tính đổi mới của giải pháp",
    description: "Giải pháp khác biệt, có lợi thế so với đối thủ hoặc cách làm hiện tại.",
  },
  {
    name: "Mô hình kinh doanh và tính khả thi",
    description: "Dòng doanh thu, chi phí, kế hoạch tài chính và lộ trình triển khai hợp lý.",
  },
  {
    name: "Tác động xã hội và môi trường",
    description: "Giá trị cho cộng đồng, việc làm hoặc môi trường, đo được bằng chỉ số.",
  },
  {
    name: "Năng lực đội và trình bày",
    description: "Đội đủ kỹ năng then chốt, thuyết trình và trả lời chất vấn thuyết phục.",
  },
];

const RUBRIC_DIGITAL: readonly DemoCriterion[] = [
  {
    name: "Tính khả thi",
    description: "Triển khai được với nguồn lực của địa phương, có kế hoạch thử nghiệm.",
  },
  {
    name: "Tính mới",
    description: "Ứng dụng ICT theo cách mới cho cộng đồng mục tiêu.",
  },
  {
    name: "Giá trị ứng dụng",
    description: "Cải thiện rõ dịch vụ công, giáo dục, y tế hoặc sinh kế của người dân.",
  },
];

// ---------- Cuộc thi ----------

export const DEMO_COMPETITIONS: readonly DemoCompetition[] = [
  {
    slug: "hackathon-du-lich-so-2027",
    title: "Hackathon Du lịch số Đà Nẵng 2027",
    template: "HACKATHON_48H",
    status: "PUBLISHED",
    field: "Du lịch số",
    organizerUnit: "clb-cong-nghe-dut",
    registrationDeadline: { day: 12 },
    minTeamSize: 3,
    maxTeamSize: 5,
    minUniversities: 2,
    eligibilitySummary:
      "Sinh viên chính quy các trường thành viên ĐHĐN. Đội 3–5 người, có thành viên của ít nhất 2 trường.",
    prizeStructure:
      "1 giải Quán quân, 1 giải Nhì, 1 giải Ba, 1 giải Triển vọng và 1 giải Yêu thích do khán giả bình chọn.",
    dropPrompt:
      "Du khách quốc tế đến Đà Nẵng thường dồn về vài điểm nổi tiếng vào cùng một khung giờ. Hãy đề xuất cách gợi ý trải nghiệm địa phương ít người biết, đúng sở thích và tránh giờ cao điểm.",
    dropPromptQuestions: [
      "Du khách cần biết gì trước khi quyết định đi một điểm mới?",
      "Dữ liệu nào về điểm đến có thể thu thập hợp pháp và cập nhật được?",
      "Cơ sở kinh doanh địa phương được lợi gì khi tham gia?",
    ],
    judges: ["giam-khao"],
    mentors: ["co-van"],
    rubric: RUBRIC_HACKATHON,
    rounds: [
      {
        name: "Vòng chung kết 48 giờ",
        status: "UPCOMING",
        opensAt: { day: 19, hour: 8 },
        submissionDeadline: { day: 21, hour: 8 },
        judgingDeadline: { day: 21, hour: 17 },
      },
    ],
    teams: [
      {
        key: "lu-khach-so",
        name: "Lữ Khách Số",
        members: ["sv01", "sv06"],
        status: "RECRUITING",
        neededAxis: "TECH_DATA",
        projectTitle: "Bản đồ trải nghiệm làng nghề theo khung giờ vắng khách",
        projectSummary:
          "Gợi ý làng nghề và quán địa phương theo sở thích, tránh giờ đông khách, kèm lịch trình đi bộ.",
      },
      {
        key: "song-han",
        name: "Sóng Hàn",
        members: ["sv03", "sv13", "sv-dut"],
        status: "ELIGIBLE",
        projectTitle: "Trợ lý hành trình đa ngôn ngữ cho khách đi bộ ven sông",
        projectSummary:
          "Ứng dụng kể chuyện theo vị trí bằng nhiều ngôn ngữ, gợi ý điểm dừng ít người biết dọc sông Hàn.",
      },
      {
        key: "hanh-trinh-xanh",
        name: "Hành Trình Xanh",
        members: ["sv05", "sv15"],
        status: "RECRUITING",
        neededAxis: "BUSINESS_MODEL",
        projectTitle: "Chấm điểm dấu chân carbon cho tour tự túc",
        projectSummary: "Ước tính phát thải của lịch trình và gợi ý phương án di chuyển xanh hơn.",
      },
    ],
    references: [REF_UNIHACK_2024, REF_AI_HACKATHON_2026],
  },
  {
    slug: "khoi-nghiep-dmst-sinh-vien-2027",
    title: "Khởi nghiệp Đổi mới sáng tạo Sinh viên liên trường 2027",
    template: "STARTUP_3_ROUNDS",
    status: "PUBLISHED",
    field: "Khởi nghiệp",
    organizerUnit: "hoi-sinh-vien-due",
    registrationDeadline: { day: 25 },
    minTeamSize: 2,
    maxTeamSize: 5,
    minUniversities: 2,
    eligibilitySummary:
      "Sinh viên các trường thành viên ĐHĐN, đội 2–5 người từ ít nhất 2 trường. Dự án chưa đạt giải cấp quốc gia.",
    prizeStructure:
      "1 giải Nhất, 1 giải Nhì, 1 giải Ba, 3 giải Khuyến khích. Ba đội dẫn đầu được ươm tạo và đề cử lên cuộc thi cấp ĐHĐN.",
    judges: ["gk-kinh-te"],
    mentors: ["co-van"],
    rubric: RUBRIC_STARTUP,
    rounds: [
      {
        name: "Vòng 1: Sơ loại ý tưởng",
        status: "UPCOMING",
        opensAt: { day: 30 },
        submissionDeadline: { day: 37 },
        judgingDeadline: { day: 40 },
      },
      {
        name: "Vòng 2: Phát triển mô hình",
        status: "UPCOMING",
        opensAt: { day: 44 },
        submissionDeadline: { day: 58 },
        judgingDeadline: { day: 61 },
        mentorSessionsPerTeam: 2,
      },
      {
        name: "Vòng 3: Chung kết gọi vốn",
        status: "UPCOMING",
        opensAt: { day: 65, hour: 8 },
        submissionDeadline: { day: 66, hour: 8 },
        judgingDeadline: { day: 66, hour: 18 },
      },
    ],
    teams: [
      {
        key: "greenloop",
        name: "GreenLoop",
        members: ["sv02", "sv10", "sv07"],
        status: "ELIGIBLE",
        projectTitle: "Thu gom và tái chế bao bì nhựa tại ký túc xá",
        projectSummary: "Máy đổi vỏ chai lấy điểm thưởng và chuỗi thu gom liên kết cơ sở tái chế.",
      },
      {
        key: "nong-san-xanh",
        name: "Nông Sản Xanh",
        members: ["sv11", "sv14"],
        status: "ELIGIBLE",
        projectTitle: "Sàn kết nối nông sản sạch Hòa Vang với bếp ăn tập thể",
        projectSummary: "Đặt hàng theo tuần, truy xuất nguồn gốc bằng mã QR cho từng lô rau.",
      },
      {
        key: "medlink",
        name: "MedLink",
        members: ["sv15"],
        status: "RECRUITING",
        neededAxis: "TECH_DATA",
        projectTitle: "Nhắc lịch tái khám và uống thuốc cho người cao tuổi",
        projectSummary:
          "Kênh nhắc qua cuộc gọi tự động cho người không dùng điện thoại thông minh.",
      },
    ],
    references: [REF_UDN_KHOI_NGHIEP_2026, REF_BK_SHARK_2026, REF_UDA_STARTUP_2025],
  },
  {
    slug: "chuyen-doi-so-cong-dong-2027",
    title: "Giải pháp Chuyển đổi số vì Cộng đồng 2027",
    template: "DIGITAL_TRANSFORMATION",
    status: "PUBLISHED",
    field: "Chuyển đổi số",
    organizerUnit: "khoa-khmt-vku",
    registrationDeadline: { day: -3 },
    minTeamSize: 2,
    maxTeamSize: 5,
    minUniversities: 2,
    eligibilitySummary:
      "Sinh viên các trường thành viên ĐHĐN, đội 2–5 người từ ít nhất 2 trường. Giải pháp hướng tới cộng đồng tại Đà Nẵng và Kon Tum.",
    prizeStructure: "1 giải Nhất, 1 giải Nhì, 2 giải Ba và 4 giải Khuyến khích.",
    judges: ["giam-khao", "gk-kinh-te"],
    mentors: ["co-van"],
    rubric: RUBRIC_DIGITAL,
    rounds: [
      {
        name: "Vòng 1: Đề xuất giải pháp chuyển đổi số",
        status: "OPEN",
        opensAt: { day: -2 },
        submissionDeadline: { day: 6 },
        judgingDeadline: { day: 9 },
        mentorSessionsPerTeam: 1,
      },
      {
        name: "Vòng 2: Thử nghiệm và bảo vệ chung kết",
        status: "UPCOMING",
        opensAt: { day: 13 },
        submissionDeadline: { day: 17 },
        judgingDeadline: { day: 19 },
      },
    ],
    teams: [
      {
        key: "pho-thong-minh",
        name: "Phố Thông Minh",
        members: ["sv12", "sv04", "sv09"],
        status: "ELIGIBLE",
        projectTitle: "Phản ánh hiện trường đô thị bằng ảnh và định vị",
        projectSummary:
          "Người dân chụp ảnh sự cố, hệ thống tự phân loại và chuyển đúng đơn vị xử lý.",
      },
      {
        key: "cho-so-son-tra",
        name: "Chợ Số Sơn Trà",
        members: ["sv16", "sv17"],
        status: "ELIGIBLE",
        projectTitle: "Thanh toán không tiền mặt cho tiểu thương chợ truyền thống",
        projectSummary: "Bộ công cụ mã QR và sổ bán hàng đơn giản cho người bán lớn tuổi.",
      },
      {
        key: "edubridge",
        name: "EduBridge",
        members: ["sv-vku", "sv13"],
        status: "ELIGIBLE",
        projectTitle: "Lớp học trực tuyến băng thông thấp cho học sinh vùng cao",
        projectSummary:
          "Bài giảng nén âm thanh và văn bản, tải trước khi có sóng, học khi mất mạng.",
      },
      {
        key: "agrisense",
        name: "AgriSense",
        members: ["sv18", "sv08"],
        status: "ELIGIBLE",
        projectTitle: "Cảm biến độ ẩm đất giá rẻ cho vườn cà phê",
        projectSummary: "Cảnh báo tưới qua tin nhắn, giảm lượng nước tưới so với tưới theo lịch.",
      },
    ],
    references: [REF_ICT_INNOVATION_2026],
  },
  {
    slug: "nckh-sinh-vien-2026-2027",
    title: "Sinh viên Nghiên cứu Khoa học liên trường 2026–2027",
    // Ba biểu mẫu của hệ thống chưa có mẫu NCKH; dùng mẫu 2 vòng rồi đổi tên vòng thành sơ khảo, chung khảo.
    template: "DIGITAL_TRANSFORMATION",
    status: "JUDGING",
    field: "Nghiên cứu khoa học",
    organizerUnit: "phong-khcn-ute",
    registrationDeadline: { day: -50 },
    minTeamSize: 1,
    maxTeamSize: 5,
    minUniversities: 1,
    eligibilitySummary:
      "Đề tài của 1–5 sinh viên, một người chịu trách nhiệm chính, tối đa 2 người hướng dẫn. Không nhận khóa luận, đồ án tốt nghiệp.",
    prizeStructure:
      "Mỗi lĩnh vực: 1 giải Nhất, 1 giải Nhì, 1 giải Ba, 1 giải Khuyến khích. Đề tài từ 85 điểm vòng sơ khảo vào chung khảo.",
    judges: ["giam-khao", "gk-kinh-te", "gk-y-duoc"],
    mentors: [],
    rubric: RUBRIC_NCKH_TT45,
    rounds: [
      {
        name: "Vòng sơ khảo",
        status: "JUDGING",
        opensAt: { day: -45 },
        submissionDeadline: { day: -12 },
        judgingDeadline: { day: 3 },
        entries: [
          {
            team: "vat-lieu-xanh",
            score: 8.6,
            progress: { "gk-kinh-te": "LOCKED", "gk-y-duoc": "IN_PROGRESS" },
          },
          {
            team: "kinh-te-so",
            score: 8.1,
            progress: { "giam-khao": "LOCKED", "gk-y-duoc": "ASSIGNED" },
          },
          {
            team: "suc-khoe-cong-dong",
            score: 7.7,
            progress: { "giam-khao": "IN_PROGRESS", "gk-kinh-te": "LOCKED" },
          },
          {
            team: "ngon-ngu-ai",
            score: 7.3,
            progress: { "gk-kinh-te": "ASSIGNED", "gk-y-duoc": "LOCKED" },
          },
          {
            team: "du-lich-ben-vung",
            score: 7.9,
            progress: { "giam-khao": "ASSIGNED", "gk-kinh-te": "LOCKED", "gk-y-duoc": "LOCKED" },
          },
        ],
      },
      {
        name: "Vòng chung khảo",
        status: "UPCOMING",
        opensAt: { day: 12 },
        submissionDeadline: { day: 14 },
        judgingDeadline: { day: 18 },
      },
    ],
    teams: [
      {
        key: "vat-lieu-xanh",
        name: "Nhóm Vật liệu Xanh",
        members: ["sv05", "sv14"],
        status: "ELIGIBLE",
        projectTitle: "Gạch không nung từ tro bay và phế thải xây dựng",
        projectSummary: "Thử nghiệm cấp phối, đo cường độ nén và so sánh chi phí với gạch nung.",
      },
      {
        key: "kinh-te-so",
        name: "Nhóm Kinh tế Số",
        members: ["sv02", "sv17"],
        status: "ELIGIBLE",
        projectTitle: "Ý định dùng ví điện tử của hộ kinh doanh nhỏ tại Đà Nẵng",
        projectSummary:
          "Khảo sát 320 hộ kinh doanh, mô hình cấu trúc tuyến tính kiểm định các nhân tố.",
      },
      {
        key: "suc-khoe-cong-dong",
        name: "Nhóm Sức khỏe Cộng đồng",
        members: ["sv07", "sv15"],
        status: "ELIGIBLE",
        projectTitle: "Kiến thức về sử dụng kháng sinh của người dân ven biển",
        projectSummary:
          "Điều tra cắt ngang và đề xuất tài liệu truyền thông phù hợp từng nhóm tuổi.",
      },
      {
        key: "ngon-ngu-ai",
        name: "Nhóm Ngôn ngữ và AI",
        members: ["sv06", "sv-otp"],
        status: "ELIGIBLE",
        projectTitle: "Đánh giá bản dịch máy Việt – Hàn trong văn bản hành chính",
        projectSummary:
          "Xây dựng bộ câu kiểm thử và thang lỗi, so sánh ba hệ thống dịch máy phổ biến.",
      },
      {
        key: "du-lich-ben-vung",
        name: "Nhóm Du lịch Bền vững",
        members: ["sv04", "sv09"],
        status: "ELIGIBLE",
        projectTitle: "Sức chứa du lịch cộng đồng tại các làng Kon Tum",
        projectSummary:
          "Ước tính sức chứa theo mùa và đề xuất lịch đón khách giảm áp lực lên bản làng.",
      },
    ],
    references: [REF_TT45, REF_UDN_NCKH_2026],
  },
  {
    slug: "sang-tao-khoa-hoc-sinh-vien-2026",
    title: "Giải thưởng Sáng tạo Khoa học Sinh viên 2026",
    template: "DIGITAL_TRANSFORMATION",
    status: "RESULTS_PUBLISHED",
    field: "Nghiên cứu khoa học",
    organizerUnit: "phong-khcn-ute",
    registrationDeadline: { day: -75 },
    minTeamSize: 1,
    maxTeamSize: 5,
    minUniversities: 1,
    eligibilitySummary:
      "Đề tài nghiên cứu của cá nhân hoặc nhóm tối đa 5 sinh viên, đã được hội đồng khoa học cấp trường thông qua.",
    prizeStructure:
      "1 giải Nhất, 1 giải Nhì, 1 giải Ba và 1 giải Khuyến khích. Mọi tác giả vào chung khảo nhận giấy chứng nhận.",
    judges: ["giam-khao", "gk-kinh-te", "gk-y-duoc"],
    mentors: [],
    rubric: RUBRIC_EUREKA,
    rounds: [
      {
        name: "Vòng sơ khảo",
        status: "DONE",
        opensAt: { day: -70 },
        submissionDeadline: { day: -50 },
        judgingDeadline: { day: -44 },
        resultsPublishAt: { day: -42 },
        results: "PUBLISHED",
        entries: [
          { team: "nang-luong-mat-troi", score: 8.7, outcome: "ADVANCED" },
          { team: "tam-ly-hoc-duong", score: 8.3, outcome: "ADVANCED" },
          { team: "duoc-lieu-tay-nguyen", score: 7.9, outcome: "ADVANCED" },
          { team: "logistics-cang-bien", score: 7.5, outcome: "ADVANCED" },
          { team: "van-hoa-cham", score: 6.8, outcome: "ELIMINATED" },
        ],
      },
      {
        name: "Vòng chung khảo",
        status: "DONE",
        opensAt: { day: -38 },
        submissionDeadline: { day: -30 },
        judgingDeadline: { day: -24 },
        resultsPublishAt: { day: -21 },
        results: "PUBLISHED",
        entries: [
          {
            team: "nang-luong-mat-troi",
            score: 9.0,
            outcome: "AWARDED",
            awardTitle: "Giải Nhất",
            medal: "GOLD",
            publicSummary: "Hệ thống bám mặt trời chi phí thấp cho mái nhà dân dụng.",
          },
          {
            team: "tam-ly-hoc-duong",
            score: 8.5,
            outcome: "AWARDED",
            awardTitle: "Giải Nhì",
            medal: "SILVER",
            publicSummary: "Thang đo căng thẳng học tập cho học sinh trung học cơ sở.",
          },
          {
            team: "duoc-lieu-tay-nguyen",
            score: 8.0,
            outcome: "AWARDED",
            awardTitle: "Giải Ba",
            medal: "BRONZE",
            publicSummary: "Định danh và bảo tồn nguồn gen dược liệu bản địa.",
          },
          {
            team: "logistics-cang-bien",
            score: 7.5,
            outcome: "AWARDED",
            awardTitle: "Giải Khuyến khích",
            publicSummary: "Tối ưu lịch xe tải ra vào cảng giảm ùn tắc giờ cao điểm.",
          },
        ],
      },
    ],
    teams: [
      {
        key: "nang-luong-mat-troi",
        name: "Nhóm Năng lượng Mặt trời",
        members: ["sv10", "sv16"],
        status: "ELIGIBLE",
        projectTitle: "Hệ thống bám mặt trời một trục chi phí thấp",
        projectSummary:
          "Tăng sản lượng điện mái nhà so với tấm pin cố định, linh kiện mua được trong nước.",
      },
      {
        key: "tam-ly-hoc-duong",
        name: "Nhóm Tâm lý Học đường",
        members: ["sv04", "sv13"],
        status: "ELIGIBLE",
        projectTitle: "Xây dựng thang đo căng thẳng học tập cho học sinh THCS",
        projectSummary: "Thích nghi thang đo, kiểm định độ tin cậy trên mẫu học sinh ba quận.",
      },
      {
        key: "duoc-lieu-tay-nguyen",
        name: "Nhóm Dược liệu Tây Nguyên",
        members: ["sv09", "sv15"],
        status: "ELIGIBLE",
        projectTitle: "Định danh loài dược liệu bản địa bằng mã vạch ADN",
        projectSummary: "Xây dựng cơ sở dữ liệu trình tự phục vụ kiểm soát nguồn gốc dược liệu.",
      },
      {
        key: "logistics-cang-bien",
        name: "Nhóm Logistics Cảng biển",
        members: ["sv11", "sv08"],
        status: "ELIGIBLE",
        projectTitle: "Mô phỏng lịch xe tải vào cảng để giảm ùn tắc",
        projectSummary: "Mô hình hàng đợi và đề xuất khung giờ hẹn cho doanh nghiệp vận tải.",
      },
      {
        key: "van-hoa-cham",
        name: "Nhóm Văn hóa Chăm",
        members: ["sv06"],
        status: "ELIGIBLE",
        projectTitle: "Số hóa hoa văn trên hiện vật điêu khắc Chăm",
        projectSummary: "Bộ ảnh và mô tả hoa văn phục vụ giáo dục di sản cho học sinh.",
      },
    ],
    references: [REF_EUREKA_2018, REF_UDN_NCKH_2026],
  },
  {
    slug: "hackathon-ai-thuong-mai-dien-tu-2026",
    title: "Hackathon AI Thương mại điện tử xuyên biên giới 2026",
    template: "HACKATHON_48H",
    status: "RESULTS_PUBLISHED",
    field: "AI & Dữ liệu",
    organizerUnit: "clb-cong-nghe-dut",
    registrationDeadline: { day: -30 },
    minTeamSize: 3,
    maxTeamSize: 5,
    minUniversities: 2,
    eligibilitySummary:
      "Sinh viên các trường thành viên ĐHĐN quan tâm lập trình, dữ liệu, kinh doanh hoặc logistics. Đội 3–5 người từ ít nhất 2 trường.",
    prizeStructure:
      "1 giải Quán quân, 1 giải Nhì, 1 giải Ba và 1 giải Triển vọng. Các đội đạt giải được giới thiệu vào chương trình ươm tạo.",
    dropPrompt:
      "Doanh nghiệp nhỏ ở Đà Nẵng muốn bán hàng ra nước ngoài nhưng thiếu người làm nội dung, chăm sóc khách và xử lý đơn. Chọn một khâu và dùng AI để giảm việc thủ công.",
    dropPromptQuestions: [
      "Khâu nào tốn thời gian nhất với một cửa hàng 3–5 người?",
      "Kết quả của AI cần người kiểm tra ở đâu để tránh sai sót với khách?",
    ],
    judges: ["giam-khao", "gk-kinh-te", "gk-y-duoc"],
    mentors: ["co-van"],
    rubric: RUBRIC_HACKATHON,
    rounds: [
      {
        name: "Vòng chung kết 48 giờ",
        status: "DONE",
        opensAt: { day: -22, hour: 8 },
        submissionDeadline: { day: -20, hour: 8 },
        judgingDeadline: { day: -20, hour: 17 },
        resultsPublishAt: { day: -20 },
        results: "PUBLISHED",
        entries: [
          {
            team: "cross-cart",
            score: 9.1,
            outcome: "AWARDED",
            awardTitle: "Giải Quán quân",
            medal: "GOLD",
            publicSummary: "Trợ lý viết mô tả sản phẩm đa ngôn ngữ theo thị trường đích.",
          },
          {
            team: "viral-lens",
            score: 8.6,
            outcome: "AWARDED",
            awardTitle: "Giải Nhì",
            medal: "SILVER",
            publicSummary: "Chấm điểm khả năng lan tỏa của video bán hàng trước khi đăng.",
          },
          {
            team: "logimind",
            score: 8.2,
            outcome: "AWARDED",
            awardTitle: "Giải Ba",
            medal: "BRONZE",
            publicSummary: "Dự báo thời gian giao hàng quốc tế theo tuyến và mùa.",
          },
          {
            team: "paybridge",
            score: 7.8,
            outcome: "AWARDED",
            awardTitle: "Giải Triển vọng",
            publicSummary: "Đối soát thanh toán đa cổng cho cửa hàng nhỏ.",
          },
          { team: "shop-sense", score: 7.1, outcome: "ELIMINATED" },
        ],
      },
    ],
    teams: [
      {
        key: "cross-cart",
        name: "Cross Cart AI",
        members: ["sv03", "sv12", "sv02"],
        status: "ELIGIBLE",
        projectTitle: "Trợ lý mô tả sản phẩm đa ngôn ngữ",
        projectSummary: "Sinh mô tả và từ khóa theo thói quen tìm kiếm của từng thị trường.",
      },
      {
        key: "viral-lens",
        name: "Viral Lens",
        members: ["sv18", "sv06", "sv16"],
        status: "ELIGIBLE",
        projectTitle: "Chấm điểm video bán hàng trước khi đăng",
        projectSummary: "Phân tích nhịp cắt, phụ đề và lời kêu gọi hành động, gợi ý chỉnh sửa.",
      },
      {
        key: "logimind",
        name: "LogiMind",
        members: ["sv01", "sv11", "sv14"],
        status: "ELIGIBLE",
        projectTitle: "Dự báo thời gian giao hàng quốc tế",
        projectSummary: "Mô hình học từ lịch sử vận đơn, báo trước đơn có nguy cơ trễ.",
      },
      {
        key: "paybridge",
        name: "PayBridge",
        members: ["sv10", "sv17", "sv08"],
        status: "ELIGIBLE",
        projectTitle: "Đối soát thanh toán đa cổng",
        projectSummary: "Gom giao dịch từ nhiều cổng, tự khớp với đơn hàng và báo chênh lệch.",
      },
      {
        key: "shop-sense",
        name: "Shop Sense",
        members: ["sv05", "sv13", "sv-dut"],
        status: "ELIGIBLE",
        projectTitle: "Trả lời tin nhắn khách hàng ngoài giờ",
        projectSummary: "Chatbot trả lời câu hỏi thường gặp và chuyển ca khó cho nhân viên.",
      },
    ],
    references: [REF_AI_HACKATHON_2026, REF_UNIHACK_2024],
  },
  {
    slug: "khoi-nghiep-xanh-2026",
    title: "Khởi nghiệp Xanh Sinh viên 2026",
    template: "STARTUP_3_ROUNDS",
    status: "RESULTS_STAGED",
    field: "Khởi nghiệp",
    organizerUnit: "hoi-sinh-vien-due",
    registrationDeadline: { day: -60 },
    minTeamSize: 2,
    maxTeamSize: 5,
    minUniversities: 2,
    eligibilitySummary:
      "Dự án khởi nghiệp về kinh tế tuần hoàn, năng lượng hoặc nông nghiệp bền vững. Đội 2–5 sinh viên từ ít nhất 2 trường.",
    prizeStructure:
      "1 giải Nhất, 1 giải Nhì, 1 giải Ba. Đội vào chung kết được cố vấn 1-1 với chuyên gia.",
    judges: ["giam-khao", "gk-kinh-te", "gk-y-duoc"],
    mentors: ["co-van"],
    rubric: RUBRIC_STARTUP,
    rounds: [
      {
        name: "Vòng 1: Sơ loại ý tưởng",
        status: "DONE",
        opensAt: { day: -55 },
        submissionDeadline: { day: -48 },
        judgingDeadline: { day: -45 },
        resultsPublishAt: { day: -44 },
        results: "PUBLISHED",
        entries: [
          { team: "ecopack", score: 8.5, outcome: "ADVANCED" },
          { team: "refill-station", score: 8.1, outcome: "ADVANCED" },
          { team: "agri-loop", score: 7.7, outcome: "ADVANCED" },
          { team: "solar-kiosk", score: 7.0, outcome: "ELIMINATED" },
        ],
      },
      {
        name: "Vòng 2: Phát triển mô hình",
        status: "DONE",
        opensAt: { day: -40 },
        submissionDeadline: { day: -28 },
        judgingDeadline: { day: -25 },
        mentorSessionsPerTeam: 2,
        resultsPublishAt: { day: -24 },
        results: "PUBLISHED",
        entries: [
          { team: "ecopack", score: 8.8, outcome: "ADVANCED" },
          { team: "refill-station", score: 8.3, outcome: "ADVANCED" },
          { team: "agri-loop", score: 7.8, outcome: "ADVANCED" },
        ],
      },
      {
        name: "Vòng 3: Chung kết gọi vốn",
        status: "JUDGING",
        opensAt: { day: -10, hour: 8 },
        submissionDeadline: { day: -9, hour: 8 },
        judgingDeadline: { day: -3 },
        resultsPublishAt: { day: 2 },
        results: "STAGED",
        entries: [
          {
            team: "ecopack",
            score: 9.0,
            outcome: "AWARDED",
            awardTitle: "Giải Nhất",
            medal: "GOLD",
            publicSummary: "Bao bì từ bã mía thay hộp xốp cho quán ăn.",
          },
          {
            team: "refill-station",
            score: 8.4,
            outcome: "AWARDED",
            awardTitle: "Giải Nhì",
            medal: "SILVER",
            publicSummary: "Trạm chiết rót chất tẩy rửa theo lít tại ký túc xá.",
          },
          {
            team: "agri-loop",
            score: 7.9,
            outcome: "AWARDED",
            awardTitle: "Giải Ba",
            medal: "BRONZE",
            publicSummary: "Ủ phân hữu cơ từ phụ phẩm cà phê cho nông hộ.",
          },
        ],
      },
    ],
    teams: [
      {
        key: "ecopack",
        name: "EcoPack",
        members: ["sv01", "sv05", "sv15"],
        status: "ELIGIBLE",
        projectTitle: "Hộp đựng thức ăn từ bã mía",
        projectSummary:
          "Thay hộp xốp ở quán ăn sinh viên, giá cạnh tranh nhờ nguồn bã mía địa phương.",
      },
      {
        key: "refill-station",
        name: "Refill Station",
        members: ["sv04", "sv10"],
        status: "ELIGIBLE",
        projectTitle: "Trạm chiết rót chất tẩy rửa theo lít",
        projectSummary: "Giảm chai nhựa dùng một lần, thanh toán bằng ví điện tử tại ký túc xá.",
      },
      {
        key: "agri-loop",
        name: "Agri Loop",
        members: ["sv09", "sv18"],
        status: "ELIGIBLE",
        projectTitle: "Phân hữu cơ từ vỏ và bã cà phê",
        projectSummary: "Quy trình ủ đơn giản cho nông hộ, bán lại phân cho vườn rau đô thị.",
      },
      {
        key: "solar-kiosk",
        name: "Solar Kiosk",
        members: ["sv16", "sv12"],
        status: "ELIGIBLE",
        projectTitle: "Ki-ốt sạc điện thoại năng lượng mặt trời",
        projectSummary: "Đặt tại bãi biển, thu phí theo lượt sạc và quảng cáo trên màn hình.",
      },
    ],
    references: [REF_UDN_KHOI_NGHIEP_2026, REF_BK_SHARK_2026],
  },
  {
    slug: "hackathon-y-te-so-2027",
    title: "Hackathon Y tế số 2027",
    template: "HACKATHON_48H",
    status: "DRAFT",
    field: "Y tế số",
    organizerUnit: "khoa-khmt-vku",
    registrationDeadline: { day: 40 },
    minTeamSize: 3,
    maxTeamSize: 5,
    minUniversities: 2,
    eligibilitySummary: "Bản nháp: BTC đang hoàn thiện điều kiện dự thi cùng khoa Y Dược.",
    prizeStructure: "Bản nháp: chờ nhà tài trợ xác nhận giá trị giải.",
    judges: [],
    mentors: [],
    rubric: RUBRIC_HACKATHON.slice(0, 3),
    rounds: [
      {
        name: "Vòng chung kết 48 giờ",
        status: "UPCOMING",
        opensAt: { day: 48, hour: 8 },
        submissionDeadline: { day: 50, hour: 8 },
        judgingDeadline: { day: 50, hour: 17 },
      },
    ],
    teams: [],
    references: [REF_AI_HACKATHON_2026],
  },
];
