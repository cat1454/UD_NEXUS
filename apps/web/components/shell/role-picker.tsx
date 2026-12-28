"use client";

import { useRef, useState, type KeyboardEvent } from "react";

import { paths } from "./navigation";

// "Bạn tham gia với vai trò nào?": chọn một vai trò để xem 3 việc vai trò đó làm được. Mỗi dòng ứng với
// màn hình đã có trong apps/web (ghi bên cạnh).

const ROLES: readonly {
  id: string;
  label: string;
  icon: keyof typeof paths;
  lead: string;
  tasks: readonly [string, string, string];
}[] = [
  {
    id: "sinh-vien",
    label: "Sinh viên",
    icon: "profile",
    lead: "Tìm cuộc thi hợp với mình và đi cùng đội tới ngày công bố kết quả.",
    tasks: [
      // /teams/new, /teams/join
      "Lập đội mới, hoặc vào đội của bạn bè bằng mã mời 6 ký tự.",
      // /teams/[teamId]/submissions/[roundId]
      "Nộp bài từng vòng, có danh sách kiểm tra tệp và đường dẫn trước khi nộp.",
      // /teams/[teamId]/results
      "Xem kết quả chi tiết của đội ngay khi Ban tổ chức công bố.",
    ],
  },
  {
    id: "co-van",
    label: "Cố vấn",
    icon: "chat",
    lead: "Đồng hành cùng các đội trong cuộc thi mà Ban tổ chức mời bạn.",
    tasks: [
      // /invitations/[token]
      "Nhận lời mời cố vấn qua email và chấp nhận ngay trên UD_NEXUS.",
      // /mentor/slots
      "Mở khung giờ để các đội đặt lịch gặp.",
      // /mentor/bookings/[bookingId]
      "Ghi góp ý cho đội sau mỗi buổi gặp.",
    ],
  },
  {
    id: "giam-khao",
    label: "Giám khảo",
    icon: "feed",
    lead: "Chấm bài công bằng, minh bạch, ở một chỗ duy nhất.",
    tasks: [
      // /judge/assignments
      "Xem danh sách bài được phân công và hạn chấm của từng vòng.",
      // /judge/assignments/[assignmentId]
      "Chấm theo từng tiêu chí, đọc bài và nhập điểm trên cùng một màn hình.",
      // /judge/rounds/[roundId]/council
      "Cùng Hội đồng chấm rà lại điểm của vòng trước khi chốt.",
    ],
  },
  {
    id: "ban-to-chuc",
    label: "Ban tổ chức",
    icon: "trophy",
    lead: "Vận hành cả cuộc thi, từ mở đăng ký tới công bố kết quả.",
    tasks: [
      // /organizer/competitions/new
      "Tạo cuộc thi từ biểu mẫu, đặt vòng thi và hạn đăng ký.",
      // /organizer/competitions/[id]/teams, /review/[submissionId]
      "Theo dõi đội thi, xác minh sinh viên và rà soát bài nộp.",
      // /organizer/competitions/[id]/judges, /results
      "Mời giám khảo, phân công bài và công bố kết quả.",
    ],
  },
];

export function RolePicker() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const role = ROLES[active]!;

  // Bàn phím theo mẫu tab của WAI-ARIA: mũi tên, Home, End. Máy tính xếp dọc nên nhận cả lên/xuống.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const last = ROLES.length - 1;
    const next =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? active === last
          ? 0
          : active + 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? active === 0
            ? last
            : active - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  };

  return (
    <section aria-labelledby="vai-tro" className="mt-12 md:mt-16">
      <h2 id="vai-tro" className="text-2xl text-balance md:text-3xl">
        Bạn tham gia với vai trò nào?
      </h2>
      <div className="mt-5 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10">
        <div
          role="tablist"
          aria-label="Vai trò"
          className="flex overflow-x-auto max-lg:border-b max-lg:border-border lg:flex-col lg:border-l lg:border-border"
        >
          {ROLES.map((item, index) => (
            <button
              key={item.id}
              ref={(node) => {
                tabs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={`vai-tro-${item.id}`}
              aria-selected={index === active}
              aria-controls="vai-tro-noi-dung"
              tabIndex={index === active ? 0 : -1}
              onClick={() => setActive(index)}
              onKeyDown={onKeyDown}
              className="inline-flex min-h-touch shrink-0 items-center gap-2.5 border-transparent px-4 font-medium text-muted transition-colors hover:text-primary focus-visible:-outline-offset-2 aria-selected:border-primary aria-selected:font-semibold aria-selected:text-primary max-lg:border-b-4 lg:-ml-px lg:border-l-4"
            >
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d={paths[item.icon]} />
              </svg>
              {item.label}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id="vai-tro-noi-dung"
          aria-labelledby={`vai-tro-${role.id}`}
          tabIndex={0}
          className="max-lg:mt-5"
        >
          <p className="text-xl font-semibold text-balance">{role.lead}</p>
          <ul className="mt-4 grid gap-x-8 md:grid-cols-3">
            {role.tasks.map((task) => (
              <li key={task} className="border-t border-border py-3">
                {task}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
