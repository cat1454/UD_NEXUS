"use client";
// Màn hình Đội của tôi (/teams): phục vụ cả hai trạng thái thực tế của sinh viên:
// (1) Chưa có đội: phân tách rõ hành động Tạo đội mới và Gia nhập bằng mã mời XXX-XXX;
// (2) Đã có đội: hiển thị danh sách đội theo từng cuộc thi, vai trò, điều kiện QT3 và khu vực gia nhập thêm.
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button, Icon, StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { schoolVisual } from "@/lib/schools";
import { applyIdentityOutcome, REJECTED_IDENTITY_COPY } from "@/lib/teams/identity-state";
import { purgeForeignInviteLinks } from "@/lib/teams/invite-link-storage";
import type { MyTeamSummaryItem, StudentIdentityState } from "@/lib/teams/server-data";
import {
  describeTeamStatusLabel,
  describeVerificationBadge,
  formatTeamMemberRole,
  formatTeamSource,
  formatVietnamDate,
} from "@/lib/teams/view-models";

import { InviteCodeJoinForm } from "./invite-code-join-form";
import { MyApplications } from "./my-applications";
import { StudentIdentityDialog, type StudentIdentityOutcome } from "./student-identity-dialog";

export interface TeamHubViewProps {
  readonly initialIdentity: StudentIdentityState;
  readonly initialTeams: readonly MyTeamSummaryItem[];
}

export function TeamHubView({ initialIdentity, initialTeams }: TeamHubViewProps) {
  const router = useRouter();
  const [identity, setIdentity] = useState<StudentIdentityState>(initialIdentity);
  const [identityDialogOpen, setIdentityDialogOpen] = useState(false);
  const [identityDialogOtpOnly, setIdentityDialogOtpOnly] = useState(false);
  const [identityDialogReason, setIdentityDialogReason] = useState<string | undefined>(undefined);
  const [identitySuccessMessage, setIdentitySuccessMessage] = useState<string | null>(null);

  // Dọn đường dẫn mời lưu tạm từ tài khoản khác nếu người dùng vừa đổi tài khoản trong cùng tab.
  useEffect(() => {
    purgeForeignInviteLinks(identity.userId);
  }, [identity.userId]);

  const hasTeams = initialTeams.length > 0;
  const verificationBadge = describeVerificationBadge(identity.verificationStatus);
  const mySchool = identity.university ? schoolVisual(identity.university.code) : null;

  function openIdentityModal(options: { readonly otpOnly?: boolean; readonly reason?: string }) {
    setIdentityDialogOtpOnly(options.otpOnly ?? false);
    setIdentityDialogReason(options.reason);
    setIdentityDialogOpen(true);
  }

  function handleIdentityCompleted(outcome: StudentIdentityOutcome) {
    setIdentity((prev) => applyIdentityOutcome(prev, outcome));
    setIdentitySuccessMessage(
      outcome.verificationStatus === "DOMAIN_VERIFIED"
        ? "Đã xác thực email trường thành công. Bạn có thể tạo hoặc gia nhập đội ngay."
        : identity.verificationRejected
          ? REJECTED_IDENTITY_COPY.saved
          : "Đã ghi nhận Trường thành viên và MSSV. Bạn có thể tạo hoặc gia nhập đội ngay trong lúc chờ BTC đối chiếu.",
    );
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6 xl:-mt-8 xl:-mb-8 xl:min-h-[calc(100dvh-4rem)] xl:bg-surface xl:pt-8 xl:pb-8 xl:shadow-[0_0_0_100vmax_var(--color-surface)] xl:[clip-path:inset(0_-100vmax)]">
      {/* Đầu trang phẳng đồng bộ /feed và /competitions */}
      <header className="flex flex-col gap-4 border-b border-border pb-5 md:flex-row md:items-end md:justify-between">
        <div className="flex max-w-2xl flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <StatusBadge status={verificationBadge.statusKey} label={verificationBadge.label} />
            {identity.university !== null && (
              <span className="inline-flex items-center gap-1.5 text-sm text-muted">
                {mySchool?.logoSrc !== null && mySchool?.logoSrc !== undefined && (
                  <Image
                    src={mySchool.logoSrc}
                    alt=""
                    width={20}
                    height={20}
                    className="size-5 shrink-0 object-contain"
                  />
                )}
                <strong className="font-mono text-xs font-semibold text-text">
                  {identity.university.code}
                </strong>
                <span aria-hidden="true" className="text-border">
                  ·
                </span>
                <span>{identity.university.name}</span>
              </span>
            )}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            Đội của tôi
          </h1>
          <p className="text-sm text-muted sm:text-base">
            {hasTeams
              ? "Quản lý đội thi theo từng cuộc thi, chia sẻ mã mời và theo dõi điều kiện dự thi."
              : "Bắt đầu hành trình dự thi bằng cách lập đội mới hoặc gia nhập đội hiện có qua mã mời 6 ký tự."}
          </p>
        </div>
        {/* Một nút tạo đội duy nhất ở đầu trang. Khi chưa xác minh, nút mở xác minh nằm ở thông báo
            ngay bên dưới, không lặp lại ở đây. */}
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          <Link
            href={{ pathname: "/teams/recruiting" }}
            className={`${actionStyles("secondary")} whitespace-nowrap`}
          >
            Xem đội đang tuyển
          </Link>
          {identity.hasValidIdentity && (
            <Link
              href={{ pathname: "/teams/new" }}
              className={`${actionStyles("cta")} whitespace-nowrap`}
            >
              Tạo đội mới
            </Link>
          )}
        </div>
      </header>

      {/* Thông báo vừa hoàn thiện định danh */}
      {identitySuccessMessage !== null && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-3 rounded-lg border border-success/30 bg-success-subtle px-4 py-3.5 text-sm text-success"
        >
          <Icon name="check" className="mt-0.5" />
          <p>{identitySuccessMessage}</p>
        </div>
      )}

      {/* Nhắc hoàn thiện định danh khi chưa có trường/MSSV */}
      {!identity.hasValidIdentity && (
        <section
          aria-label="Hoàn thiện định danh sinh viên"
          className="flex flex-col gap-3 rounded-lg border border-warning-strong/40 bg-warning-subtle p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-warning-strong"
            >
              <Icon name="alert" />
            </span>
            <div className="flex flex-col gap-1">
              <h2 className="text-base text-warning">
                {identity.verificationRejected
                  ? REJECTED_IDENTITY_COPY.title
                  : "Cần xác minh trường thành viên trước khi lập hoặc gia nhập đội"}
              </h2>
              <p className="text-sm text-text">
                {identity.verificationRejected
                  ? REJECTED_IDENTITY_COPY.description
                  : "Tài khoản email cá nhân cần xác minh nhanh qua OTP email trường Đại học Đà Nẵng hoặc khai báo Trường + MSSV (chỉ thực hiện một lần)."}
              </p>
            </div>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() =>
              openIdentityModal({
                reason:
                  "Xác minh nhanh bằng email trường Đại học Đà Nẵng hoặc khai báo Trường + MSSV để tạo đội và gia nhập đội thi.",
              })
            }
            className="shrink-0"
          >
            Xác minh ngay
          </Button>
        </section>
      )}

      {/* Gợi ý nâng cấp lên DOMAIN_VERIFIED (không chặn luồng) khi đã khai báo dự phòng */}
      {identity.hasValidIdentity && identity.verificationStatus === "UNVERIFIED" && (
        <section
          aria-label="Xác minh nhanh bằng email trường"
          className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <Icon name="info" className="mt-1 text-info" />
            <p className="text-sm text-muted">
              Hồ sơ sinh viên của bạn đang ở trạng thái{" "}
              <strong className="font-semibold text-text">Chờ đối chiếu</strong>. Bạn vẫn tạo và gia
              nhập đội bình thường, hoặc xác minh ngay bằng email trường Đại học Đà Nẵng để nhận huy
              hiệu xác thực.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              openIdentityModal({
                otpOnly: true,
                reason:
                  "Xác minh bằng mã OTP 6 số gửi tới email trường Đại học Đà Nẵng để nhận huy hiệu Đã xác thực trường ngay mà không cần chờ đối chiếu.",
              })
            }
            className="shrink-0"
          >
            Xác minh email trường
          </Button>
        </section>
      )}

      {!hasTeams ? (
        /* Trạng thái 1: Người dùng chưa có đội — chia 2 cột phẳng ngăn bằng đường kẻ 1 px */
        <div className="grid gap-8 lg:grid-cols-2 lg:gap-0 lg:divide-x lg:divide-border">
          <section
            aria-labelledby="create-team-heading"
            className="flex flex-col justify-between gap-5 lg:pr-8"
          >
            <div className="flex flex-col gap-2.5">
              <p className="text-xs font-semibold tracking-wider text-primary uppercase">
                Lựa chọn 1 · Vai trò Trưởng nhóm
              </p>
              <h2 id="create-team-heading" className="text-xl font-semibold text-text">
                Tạo đội thi mới
              </h2>
              <p className="text-muted">
                Chọn cuộc thi đang mở đăng ký, đặt tên đội và nhận ngay mã mời dạng{" "}
                <span className="font-mono font-medium text-text">XXX-XXX</span> cùng đường dẫn mời
                để gửi cho đồng đội khác trường.
              </p>
              <ul className="mt-1 flex flex-col gap-1.5 text-sm text-muted">
                <li className="flex items-start gap-2">
                  <Icon name="check" className="mt-0.5 text-success" />
                  <span>Bạn giữ quyền Trưởng nhóm, quản lý mã mời và nộp hồ sơ vòng thi.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Icon name="check" className="mt-0.5 text-success" />
                  <span>
                    Có thể lập đội trước và tiếp tục tuyển đủ thành viên theo thể lệ cuộc thi.
                  </span>
                </li>
              </ul>
            </div>
            <p className="border-t border-border/70 pt-4 text-sm text-muted">
              {identity.hasValidIdentity
                ? "Bấm Tạo đội mới ở đầu trang để bắt đầu."
                : "Xác minh trường thành viên ở thông báo phía trên để mở bước tạo đội."}
            </p>
          </section>

          <section
            aria-labelledby="join-team-heading"
            className="flex flex-col gap-4 border-t border-border pt-8 lg:border-t-0 lg:pt-0 lg:pl-8"
          >
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold tracking-wider text-primary uppercase">
                Lựa chọn 2 · Vai trò Thành viên
              </p>
              <h2 id="join-team-heading" className="text-xl font-semibold text-text">
                Gia nhập đội bằng mã mời
              </h2>
              <p className="text-muted">
                Nhập mã 6 ký tự từ Trưởng nhóm (ví dụ{" "}
                <span className="font-mono font-medium text-text">K7X-P3M</span>) hoặc mở trực tiếp
                đường dẫn mời được chia sẻ.
              </p>
            </div>
            <InviteCodeJoinForm
              onIdentityRequired={() =>
                openIdentityModal({
                  reason:
                    "Hoàn thiện thông tin trường thành viên trước khi gia nhập đội để hệ thống xác minh hồ sơ sinh viên và kiểm tra điều kiện dự thi.",
                })
              }
              onJoined={(result) => {
                router.refresh();
                router.push(`/teams/${result.teamId}?joined=1`);
              }}
            />
          </section>
        </div>
      ) : (
        /* Trạng thái 2: Người dùng đã có ít nhất một đội */
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
          <section aria-labelledby="my-teams-list-heading" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2
                id="my-teams-list-heading"
                className="text-xs font-semibold tracking-wider text-muted uppercase"
              >
                Danh sách đội đang tham gia ({initialTeams.length})
              </h2>
              <p className="text-sm text-muted">Mỗi cuộc thi bạn tham gia tối đa một đội.</p>
            </div>

            <ul className="flex flex-col gap-4">
              {initialTeams.map((team) => {
                const sourceLabel = formatTeamSource(team.source);
                const leadSchool = schoolVisual(team.universityCodes[0] ?? "");
                return (
                  <li
                    key={team.teamId}
                    className="group relative overflow-hidden rounded-xl border border-border bg-surface transition-colors duration-(--duration-fast) hover:border-primary/45"
                  >
                    <div
                      aria-hidden="true"
                      className="h-[3px] w-full"
                      style={{ backgroundColor: leadSchool.color }}
                    />
                    <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                          <StatusBadge
                            status={team.status}
                            label={describeTeamStatusLabel(team.status)}
                          />
                          <span aria-hidden="true" className="text-border">
                            ·
                          </span>
                          <span className="font-medium text-text">
                            {formatTeamMemberRole(team.myRole)}
                          </span>
                          {sourceLabel !== null && (
                            <>
                              <span aria-hidden="true" className="text-border">
                                ·
                              </span>
                              <span>{sourceLabel}</span>
                            </>
                          )}
                        </div>

                        <h3 className="text-lg font-semibold text-text">
                          <Link
                            href={{ pathname: `/teams/${team.teamId}` }}
                            className="inline-flex min-h-touch items-center underline-offset-4 transition-colors duration-(--duration-fast) group-hover:text-primary hover:underline md:min-h-target"
                          >
                            {team.name}
                          </Link>
                        </h3>

                        <p className="text-sm text-muted">{team.competition.title}</p>

                        <dl className="mt-1 flex flex-wrap gap-x-6 gap-y-2 border-t border-border/70 pt-3 text-sm text-muted">
                          <div className="flex items-center gap-1.5">
                            <dt>Thành viên:</dt>
                            <dd className="font-semibold text-text tabular-nums">
                              {team.memberCount}/{team.competition.maxTeamSize}
                            </dd>
                          </div>
                          {team.competition.minUniversities > 1 && (
                            <div className="flex items-center gap-1.5">
                              <dt>Liên trường:</dt>
                              <dd className="inline-flex flex-wrap items-center gap-1.5 font-semibold text-text tabular-nums">
                                <span>
                                  {team.universityCount}/{team.competition.minUniversities} trường
                                </span>
                                {team.universityCodes.length > 0 && (
                                  <span className="inline-flex items-center gap-1.5 font-normal text-muted">
                                    (
                                    {team.universityCodes.map((code, index) => (
                                      <span key={code} className="inline-flex items-center gap-1">
                                        <span
                                          aria-hidden="true"
                                          className="size-2 rounded-full"
                                          style={{ backgroundColor: schoolVisual(code).color }}
                                        />
                                        <span className="font-mono text-xs text-text">{code}</span>
                                        {index < team.universityCodes.length - 1 && ","}
                                      </span>
                                    ))}
                                    )
                                  </span>
                                )}
                              </dd>
                            </div>
                          )}
                          <div className="flex items-center gap-1.5">
                            <dt>Hạn đăng ký:</dt>
                            <dd className="font-medium text-text tabular-nums">
                              {formatVietnamDate(team.competition.registrationDeadline)}
                            </dd>
                          </div>
                        </dl>
                      </div>

                      <div className="shrink-0">
                        <Link
                          href={{ pathname: `/teams/${team.teamId}` }}
                          className={actionStyles("secondary", "sm")}
                        >
                          Vào không gian đội
                          <Icon
                            name="arrow-right"
                            className="transition-transform duration-(--duration-fast) group-hover:translate-x-0.5"
                          />
                        </Link>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <aside className="flex flex-col gap-4 border-t border-border pt-6 lg:sticky lg:top-24 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-7">
            <section aria-labelledby="join-another-team-heading">
              <h2
                id="join-another-team-heading"
                className="text-xs font-semibold tracking-wider text-muted uppercase"
              >
                Gia nhập đội ở cuộc thi khác
              </h2>
              <p className="mt-2 mb-4 text-sm text-muted">
                Có mã mời từ đồng đội ở một cuộc thi khác? Nhập mã 6 ký tự bên dưới.
              </p>
              <InviteCodeJoinForm
                onIdentityRequired={() =>
                  openIdentityModal({
                    reason:
                      "Hoàn thiện thông tin trường thành viên trước khi gia nhập đội thi mới.",
                  })
                }
                onJoined={(result) => {
                  router.refresh();
                  router.push(`/teams/${result.teamId}?joined=1`);
                }}
              />
            </section>
          </aside>
        </div>
      )}

      <MyApplications />

      <StudentIdentityDialog
        open={identityDialogOpen}
        onClose={() => setIdentityDialogOpen(false)}
        contextReason={identityDialogReason}
        initialHasStudentCodeConsent={identity.hasStudentCodeConsent}
        otpOnly={identityDialogOtpOnly}
        onCompleted={handleIdentityCompleted}
      />
    </div>
  );
}
