// Trang mẫu component (T-037): nơi đối chiếu trạng thái từng component và kiểm axe
// ở 375 px, 1024 px cảm ứng và 1280 px.
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import {
  Button,
  Card,
  CountdownTimer,
  DataTable,
  EmptyState,
  GatedContent,
  LoadingSkeleton,
  NotFoundState,
  STATUS_DEFINITIONS,
  SelectField,
  StatusBadge,
  TextField,
  type DataTableColumn,
  type KnownStatus,
  type StatusTone,
} from "@/components/ui";

import {
  DialogDemo,
  ErrorAlertDemo,
  ExpiredContestCountdownDemo,
  LiveSessionCountdownDemo,
} from "./shared-components-demo";

export const metadata: Metadata = {
  title: "Design system",
  robots: { index: false, follow: false },
};

const COLORS = [
  ["--color-primary", "Đường dẫn, nút chính, vòng focus"],
  ["--color-cta", "Nút hành động chính tương phản cao"],
  ["--color-success", "Thành công"],
  ["--color-warning", "Cảnh báo (chữ)"],
  ["--color-danger", "Lỗi, nút nguy hiểm"],
  ["--color-info", "Thông tin trung tính"],
  ["--color-system", 'Nhãn "Hệ thống"'],
  ["--color-text", "Chữ chính"],
  ["--color-text-muted", "Chữ phụ"],
  ["--color-border-control", "Viền ô nhập, nút phụ"],
] as const;

const TONE_TITLES: Record<StatusTone, string> = {
  success: "Xanh lá · hoàn tất",
  warning: "Vàng · cần chú ý",
  danger: "Đỏ · bị chặn",
  info: "Xanh dương · đang diễn ra",
  muted: "Xám · đã kết thúc",
};

interface TeamRow {
  readonly id: string;
  readonly name: string;
  readonly universities: number;
  readonly members: number;
  readonly status: KnownStatus;
}

const TEAMS: readonly TeamRow[] = [
  { id: "t1", name: "Đà Nẵng Xanh", universities: 2, members: 4, status: "ELIGIBLE" },
  { id: "t2", name: "Sông Hàn Data", universities: 1, members: 3, status: "RECRUITING" },
  { id: "t3", name: "Lab to Market", universities: 3, members: 5, status: "SUBMITTED" },
  { id: "t4", name: "Nhóm thử nghiệm", universities: 1, members: 1, status: "WITHDRAWN" },
];

const TEAM_COLUMNS: readonly DataTableColumn<TeamRow>[] = [
  { key: "name", header: "Đội", cell: (row) => row.name },
  { key: "universities", header: "Số trường", cell: (row) => row.universities, numeric: true },
  { key: "members", header: "Thành viên", cell: (row) => row.members, numeric: true },
  { key: "status", header: "Trạng thái", cell: (row) => <StatusBadge status={row.status} /> },
];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="text-2xl">
        {title}
      </h2>
      {children}
    </section>
  );
}

export default function DesignSystemPage() {
  const statusesByTone = Object.entries(STATUS_DEFINITIONS).reduce<Record<StatusTone, string[]>>(
    (groups, [status, { tone }]) => ({ ...groups, [tone]: [...groups[tone], status] }),
    { success: [], warning: [], danger: [], info: [], muted: [] },
  );

  return (
    <main className="mx-auto flex max-w-[1200px] flex-col gap-8 px-4 py-8 md:px-8">
      <header className="flex flex-col gap-2 rounded-lg bg-hero p-6">
        <h1 className="text-3xl">Design system UD_NEXUS</h1>
        <p className="text-muted">
          Dùng phím Tab để kiểm tra thứ tự di chuyển giữa các nút, ô nhập và đường dẫn.
        </p>
        <div className="flex flex-wrap gap-x-6">
          <Link
            href="/design-system/shell"
            className="inline-flex min-h-touch w-fit items-center font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
          >
            Xem thử điều hướng theo vai trò
          </Link>
          <a
            href="/ud-nexus-intro.svg"
            className="inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
          >
            Xem hoạt ảnh ghép chữ UD_NEXUS
          </a>
        </div>
      </header>
      <nav
        aria-label="Thành phần giao diện"
        className="flex flex-wrap gap-x-2 gap-y-1 border-b border-border pb-4"
      >
        {[
          ["mau", "Màu"],
          ["nut", "Nút"],
          ["o-nhap", "Ô nhập"],
          ["o-chon", "Ô chọn"],
          ["huy-hieu", "Huy hiệu trạng thái"],
          ["the", "Thẻ"],
          ["bang", "Bảng"],
          ["dong-ho", "Đồng hồ đếm ngược"],
          ["thong-bao-loi", "Thông báo lỗi"],
          ["trang-thai", "Trạng thái"],
          ["hop-thoai", "Hộp thoại"],
        ].map(([id, title]) => (
          <a
            key={id}
            href={`#${id}`}
            className="inline-flex min-h-touch items-center rounded-md px-3 text-sm font-medium text-primary hover:bg-primary-subtle hover:underline"
          >
            {title}
          </a>
        ))}
      </nav>

      <Section id="mau" title="Màu">
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {COLORS.map(([token, use]) => (
            <li key={token} className="flex items-center gap-3 rounded-md bg-surface p-3 shadow-sm">
              <span
                aria-hidden="true"
                className="size-10 shrink-0 rounded-md border border-border"
                style={{ backgroundColor: `var(${token})` }}
              />
              <span className="flex flex-col">
                <code className="font-mono text-sm">{token}</code>
                <span className="text-sm text-muted">{use}</span>
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="nut" title="Nút">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Nút chính</Button>
          <Button variant="cta">Nộp chính thức</Button>
          <Button variant="secondary">Nút phụ</Button>
          <Button variant="danger">Rời đội</Button>
          <Button variant="text">Nút văn bản</Button>
          <Button size="sm" variant="secondary">
            Nút nhỏ
          </Button>
        </div>
        <div className="flex flex-col items-start gap-3">
          <Button loading>Đang lưu</Button>
          <Button variant="cta" disabledReason="Cần ít nhất 2 trường trong đội để nộp bài.">
            Nộp chính thức
          </Button>
        </div>
      </Section>

      <Section id="o-nhap" title="Ô nhập">
        <form className="grid max-w-xl gap-6" action="#">
          <TextField label="Tên đội" name="teamName" required autoComplete="off" />
          <TextField
            label="Nhận định viết sẵn"
            name="statement"
            autoComplete="off"
            hint="Một đến hai câu về vấn đề bạn muốn giải quyết."
            maxLength={250}
            defaultValue="Thiếu dữ liệu mở về chất lượng nước sông Hàn."
          />
          <TextField
            label="Mã mời"
            name="inviteCode"
            autoComplete="off"
            spellCheck={false}
            defaultValue="K7X-P3"
            error="Mã mời gồm 6 ký tự. Kiểm tra lại mã trưởng nhóm gửi."
            inputClassName="font-mono"
          />
          <TextField
            label="Email trường"
            name="schoolEmail"
            type="email"
            autoComplete="email"
            spellCheck={false}
            disabled
            defaultValue="sv@vku.udn.vn"
          />
          <div>
            <Button type="reset" variant="secondary">
              Khôi phục giá trị ban đầu
            </Button>
          </div>
        </form>
      </Section>

      <Section id="o-chon" title="Ô chọn">
        <div className="grid max-w-xl gap-6">
          <SelectField label="Sắp xếp" name="sort" defaultValue="createdAt,desc">
            <option value="createdAt,desc">Mới đăng trước</option>
            <option value="createdAt,asc">Cũ trước</option>
          </SelectField>
          <SelectField
            label="Trạng thái cuộc thi"
            name="status"
            required
            hint="Lựa chọn áp dụng ngay khi thay đổi."
            defaultValue="OPEN"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="OPEN">Đang mở đăng ký</option>
            <option value="UPCOMING">Sắp diễn ra</option>
            <option value="JUDGING">Đang chấm điểm</option>
          </SelectField>
          <SelectField
            label="Giải thưởng"
            name="award"
            defaultValue=""
            error="Chọn một giải thưởng trước khi lưu."
          >
            <option value="">Chọn giải thưởng</option>
            <option value="FIRST">Giải Nhất</option>
            <option value="SECOND">Giải Nhì</option>
          </SelectField>
          <SelectField label="Đơn vị tổ chức" name="unit" disabled defaultValue="DUT">
            <option value="DUT">Trường Đại học Bách khoa</option>
          </SelectField>
        </div>
      </Section>

      <Section id="huy-hieu" title="Huy hiệu trạng thái">
        <div className="grid gap-4 md:grid-cols-2">
          {(Object.keys(TONE_TITLES) as StatusTone[]).map((tone) => (
            <div key={tone} className="flex flex-col gap-2">
              <h3 className="text-base">{TONE_TITLES[tone]}</h3>
              <ul className="flex flex-wrap gap-2">
                {statusesByTone[tone].map((status) => (
                  <li key={status}>
                    <StatusBadge status={status} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      <Section id="the" title="Thẻ">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Card
            title="Hackathon Đà Nẵng Xanh 2027"
            href="/"
            description="Cả thẻ là một đường dẫn, trình đọc màn hình chỉ đọc tên cuộc thi."
            footer="Còn 5 ngày 04:12 để đăng ký"
          >
            <StatusBadge status="OPEN" />
          </Card>
          <Card
            title="Cuộc thi Khởi nghiệp Xanh Đại học Đà Nẵng"
            href="/"
            description="Thẻ đường dẫn có nút riêng: nút nằm trên lớp phủ nên bấm nút không mở thẻ."
          >
            <div>
              <Button size="sm" variant="secondary">
                Lưu cuộc thi
              </Button>
            </div>
          </Card>
          <Card
            title="Đội Sông Hàn Data"
            description="Thẻ thường, nút bên trong có vùng bấm riêng."
            footer="3/5 thành viên · 1 trường"
          >
            <div className="flex flex-wrap gap-2">
              <StatusBadge status="RECRUITING" />
              <Button size="sm" variant="secondary">
                Xem đội
              </Button>
            </div>
          </Card>
        </div>
      </Section>

      <Section id="bang" title="Bảng">
        <p className="text-muted">
          Từ 768 px là bảng có tiêu đề cột dính; hẹp hơn chuyển thành thẻ.
        </p>
        <DataTable
          caption="Đội đăng ký cuộc thi Hackathon Đà Nẵng Xanh 2027"
          columns={TEAM_COLUMNS}
          rows={TEAMS}
          rowKey={(row) => row.id}
        />
        <DataTable
          caption="Đội bị loại"
          columns={TEAM_COLUMNS}
          rows={[]}
          rowKey={(row) => row.id}
          empty="Chưa có đội nào bị loại."
        />
      </Section>

      <Section id="dong-ho" title="Đồng hồ đếm ngược">
        <p className="text-muted">
          Đồng bộ theo giờ máy chủ (<code>serverTime</code>). Tách ngày, giờ, phút thành từng ô số
          lớn kèm huy hiệu trạng thái rõ màu nền + biểu tượng: bình thường xám, dưới 72 giờ vàng
          cam, 60 giây cuối đỏ kèm vòng tiến độ co dần (tắt hiệu ứng khi bật giảm chuyển động) và
          làm mờ thẻ khi hết hạn. Trình đọc màn hình chỉ tự thông báo theo mốc; nhấn Tab vào đồng hồ
          phiên để nghe thời gian còn lại bất kỳ lúc nào.
        </p>
        <div className="grid items-start gap-5 md:grid-cols-2">
          <CountdownTimer
            label="Hạn đăng ký"
            serverTime="2026-12-12T00:00:00.000Z"
            deadline="2026-12-17T04:12:00.000Z"
            totalDurationSeconds={7 * 86_400}
            tickIntervalMs={0}
          />
          <CountdownTimer
            label="Hạn nộp bài"
            serverTime="2026-12-12T00:00:00.000Z"
            deadline="2026-12-14T05:12:00.000Z"
            tickIntervalMs={0}
          />
          <LiveSessionCountdownDemo />
          <ExpiredContestCountdownDemo />
        </div>
      </Section>

      <Section id="thong-bao-loi" title="Thông báo lỗi kèm hướng dẫn">
        <ErrorAlertDemo />
      </Section>

      <Section id="trang-thai" title="Trạng thái tải, trống và không có quyền">
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <h3 className="text-base">Đang tải (skeleton cùng kích thước nội dung thật)</h3>
            <LoadingSkeleton variant="card" count={3} label="Đang tải danh sách cuộc thi" />
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <EmptyState
              title="Chưa có đội nào trong cuộc thi này"
              description="Bạn có thể khởi tạo đội mới hoặc nhập mã mời 6 ký tự từ Trưởng nhóm."
              action={<Button>Tạo đội mới</Button>}
            />
            <GatedContent
              title="Nội dung dành cho thành viên đã đăng nhập"
              description="Khách vãng lai chỉ xem được trích đoạn ý tưởng. Đăng nhập để đọc toàn văn và gửi yêu cầu kết nối."
              action={<Button variant="secondary">Đăng nhập với Google</Button>}
            />
          </div>
          <NotFoundState headingLevel={3} />
        </div>
      </Section>

      <Section id="hop-thoai" title="Hộp thoại">
        <p className="text-muted">
          Khóa focus bên trong, nhấn Esc để đóng và trả focus về nút đã mở. Hộp thoại không thể hoàn
          tác yêu cầu nút xác nhận nêu rõ hậu quả cụ thể.
        </p>
        <DialogDemo />
      </Section>
    </main>
  );
}
