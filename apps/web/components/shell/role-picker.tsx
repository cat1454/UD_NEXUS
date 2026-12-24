"use client";

import { useRef, useState, type KeyboardEvent } from "react";

import { paths } from "./navigation";

// "Bạn tham gia với vai trò nào?": chọn một vai trò để xem 3 việc vai trò đó làm được. Mỗi dòng ứng với
// màn hình đã có trong apps/web (ghi bên cạnh). Màn hình cố vấn (SC-34, SC-35) chưa làm nên gắn
// "Sắp có", không nói như đã dùng được.

interface Task {
  readonly text: string;
  readonly soon?: boolean;
}

const ROLES: readonly {
  id: string;
  label: string;
  icon: keyof typeof paths;
  lead: string;
  tasks: readonly [Task, Task, Task];
}[] = [
  {
    id: "sinh-vien",
    label: "Sinh viên",
    icon: "profile",
    lead: "Tìm cuộc thi hợp với mình và đi cùng đội tới ngày công bố kết quả.",
    tasks: [
      // /teams/new, /teams/join
      { text: "Lập đội mới, hoặc vào đội của bạn bè bằng mã mời 6 ký tự." },
      // /teams/[teamId]/submissions/[roundId]
      { text: "Nộp bài từng vòng, có danh sách kiểm tra tệp và đường dẫn trước khi nộp." },
      // /teams/[teamId]/results
      { text: "Xem kết quả chi tiết của đội ngay khi Ban tổ chức công bố." },
    ],
  },
  {
    id: "co-van",
    label: "Cố vấn",
    icon: "chat",
    lead: "Đồng hành cùng các đội trong cuộc thi mà Ban tổ chức mời bạn.",
    tasks: [
      // /invitations/[token]
      { text: "Nhận lời mời cố vấn qua email và chấp nhận ngay trên UD_NEXUS." },
      { text: "Mở khung giờ để các đội đặt lịch gặp.", soon: true },
      { text: "Ghi góp ý vào hồ sơ đội sau mỗi buổi gặp.", soon: true },
    ],
  },
  {
    id: "giam-khao",
    label: "Giám khảo",
    icon: "feed",
    lead: "Chấm bài công bằng, minh bạch, ở một chỗ duy nhất.",
    tasks: [
      // /judge/assignments
      { text: "Xem danh sách bài được phân công và hạn chấm của từng vòng." },
      // /judge/assignments/[assignmentId]
      { text: "Chấm theo từng tiêu chí, đọc bài và nhập điểm trên cùng một màn hình." },
      // /judge/rounds/[roundId]/council
      { text: "Cùng Hội đồng chấm rà lại điểm của vòng trước khi chốt." },
    ],
  },
  {
    id: "ban-to-chuc",
    label: "Ban tổ chức",
    icon: "trophy",
    lead: "Vận hành cả cuộc thi, từ mở đăng ký tới công bố kết quả.",
    tasks: [
      // /organizer/competitions/new
      { text: "Tạo cuộc thi từ biểu mẫu, đặt vòng thi và hạn đăng ký." },
      // /organizer/competitions/[id]/teams, /review/[submissionId]
      { text: "Theo dõi đội thi, xác minh sinh viên và rà soát bài nộp." },
      // /organizer/competitions/[id]/judges, /results
      { text: "Mời giám khảo, phân công bài và công bố kết quả." },
    ],
  },
];

export function RolePicker() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const role = ROLES[active]!;

  // Bàn phím theo mẫu tab của WAI-ARIA: mũi tên trái/phải, Home, End.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const last = ROLES.length - 1;
    const next =
      event.key === "ArrowRight"
        ? active === last
          ? 0
          : active + 1
        : event.key === "ArrowLeft"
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
      <p className="text-sm font-semibold text-primary">Dành cho ai</p>
      <h2 id="vai-tro" className="mt-1 text-2xl text-balance md:text-3xl">
        Bạn tham gia với vai trò nào?
      </h2>
      <div
        role="tablist"
        aria-label="Vai trò"
        className="mt-5 flex gap-2 overflow-x-auto rounded-full border border-border bg-surface p-1 shadow-sm sm:inline-flex"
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
            className="inline-flex min-h-touch shrink-0 items-center gap-2 rounded-full px-4 font-medium text-muted transition-colors hover:text-primary aria-selected:bg-primary aria-selected:text-white"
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
        className="mt-4 rounded-2xl border border-border bg-surface p-5 shadow-sm md:p-7"
      >
        <p className="text-lg font-semibold">{role.lead}</p>
        <ol className="mt-4 grid gap-3 md:grid-cols-3">
          {role.tasks.map((task, index) => (
            <li
              key={task.text}
              className="flex gap-3 rounded-xl bg-surface-page p-4 md:flex-col md:gap-2"
            >
              <span
                aria-hidden="true"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-subtle font-mono text-sm font-semibold text-primary-hover"
              >
                {index + 1}
              </span>
              <span>
                {task.text}
                {task.soon && (
                  <span className="ml-2 inline-block rounded-full bg-warning-subtle px-2 text-xs font-semibold text-warning">
                    Sắp có
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
