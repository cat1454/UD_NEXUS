// Cột giới thiệu của SC-05 (wireframe 03): nền xanh băng nhạt, ba điểm nhấn và ghi chú Microsoft 365.
// Không có phần tử tương tác; trên di động nằm dưới thẻ đăng nhập.
import { Icon, type IconName } from "@/components/ui";

const FACTS: readonly { icon: IconName; label: string; value: string }[] = [
  { icon: "check", label: "Xác thực email Đại học Đà Nẵng", value: "Huy hiệu tự động" },
  { icon: "chat", label: "Phiên ghép đội 20:00", value: "Ẩn danh 12 phút" },
  { icon: "lock", label: "Quyền dữ liệu cá nhân", value: "Luật 91/2025/QH15" },
];

export function LoginIntro({ className }: { readonly className?: string }) {
  return (
    <aside
      aria-labelledby="gioi-thieu-dang-nhap"
      className={`flex flex-col gap-5 rounded-lg border border-border bg-hero p-5 max-lg:order-last md:p-8 ${className ?? ""}`}
    >
      <ul className="flex flex-wrap gap-2 text-sm font-medium text-primary-hover">
        <li className="rounded-full bg-surface px-3 py-1">Hệ sinh thái Đại học Đà Nẵng</li>
        <li className="rounded-full bg-surface px-3 py-1">9 trường thành viên</li>
      </ul>
      <div>
        <h2 id="gioi-thieu-dang-nhap" className="text-xl md:text-2xl">
          Kết nối sinh viên Đại học Đà Nẵng, lập đội thi &amp; nghiên cứu khoa học
        </h2>
        <p className="mt-2 text-muted">
          Đăng nhập bằng tài khoản Google, không cần tạo hay nhớ mật khẩu mới.
        </p>
      </div>
      <dl className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4">
        {FACTS.map((fact) => (
          <div key={fact.label} className="flex flex-wrap items-center justify-between gap-x-4">
            <dt className="flex items-center gap-2 text-sm text-muted">
              <Icon name={fact.icon} className="size-4" />
              {fact.label}
            </dt>
            <dd className="text-sm font-medium">{fact.value}</dd>
          </div>
        ))}
      </dl>
      <p className="rounded-md border border-border bg-surface p-4 text-sm text-muted">
        <strong className="font-semibold text-text">Sinh viên dùng Microsoft 365</strong> (như ĐH
        Bách khoa <code className="font-mono">@sv1.dut.udn.vn</code>, ĐH Ngoại ngữ{" "}
        <code className="font-mono">@sv.ufl.udn.vn</code>…) đăng nhập bằng Google rồi xác minh 1 lần
        bằng mã OTP 6 số gửi về email trường để nhận huy hiệu ngay (hoặc khai báo Trường + MSSV nếu
        chưa có email trường).
      </p>
    </aside>
  );
}
