"use client";
// Hộp thoại SC-08: Xác minh sinh viên ĐHĐN (U02, QT1, QT12, ADR-15).
// Hai cách rõ ràng: (1) OTP 6 số gửi tới email trường → DOMAIN_VERIFIED ngay;
// (2) Dự phòng khai báo Trường thành viên + MSSV kèm chấp thuận STUDENT_CODE → UNVERIFIED chờ BTC đối chiếu.
import { STUDENT_CODE_MAX_LENGTH } from "@ud-nexus/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import { Button, Dialog, ErrorAlert, Icon, LoadingSkeleton, TextField } from "@/components/ui";
import {
  ClientApiError,
  grantDataConsents,
  isClientApiError,
  listUniversities,
  requestSchoolEmailOtp,
  updateStudentIdentity,
  verifySchoolEmailOtp,
  type UniversityItem,
} from "@/lib/teams/api-client";
import { formatRetryAfterDuration } from "@/lib/teams/view-models";

export type StudentIdentityTab = "otp" | "fallback";

export interface StudentIdentityOutcome {
  readonly verificationStatus: "DOMAIN_VERIFIED" | "UNVERIFIED";
  readonly universityId: string;
  readonly schoolEmail?: string;
}

export interface StudentIdentityDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  /** Lý do ngữ cảnh hiển thị ở đầu hộp thoại (ví dụ trước khi tạo/gia nhập đội). */
  readonly contextReason?: string;
  /** Tài khoản đã có sẵn chấp thuận STUDENT_CODE ở phiên bản điều khoản hiện hành chưa. */
  readonly initialHasStudentCodeConsent: boolean;
  /** Chỉ hiện tab OTP khi người dùng đã khai báo Trường + MSSV nhưng muốn nâng lên DOMAIN_VERIFIED. */
  readonly otpOnly?: boolean;
  /** Tab mặc định khi mở hộp thoại. */
  readonly defaultTab?: StudentIdentityTab;
  readonly onCompleted: (outcome: StudentIdentityOutcome) => void;
}

export function StudentIdentityDialog({
  open,
  onClose,
  contextReason,
  initialHasStudentCodeConsent,
  otpOnly = false,
  defaultTab = "otp",
  onCompleted,
}: StudentIdentityDialogProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<StudentIdentityTab>(otpOnly ? "otp" : defaultTab);

  // --- Trạng thái Cách 1: Email trường + OTP 6 số ---
  const [schoolEmail, setSchoolEmail] = useState("");
  const [otpSentToEmail, setOtpSentToEmail] = useState<string | null>(null);
  const [otpSentCount, setOtpSentCount] = useState(0);
  const [otpCode, setOtpCode] = useState("");
  const [resendSeconds, setResendSeconds] = useState(0);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [otpError, setOtpError] = useState<ClientApiError | null>(null);
  const [otpFieldError, setOtpFieldError] = useState<string | null>(null);
  const [emailFieldError, setEmailFieldError] = useState<string | null>(null);
  const [otpNotice, setOtpNotice] = useState<string | null>(null);

  // --- Trạng thái Cách 2: Trường + MSSV (Dự phòng) ---
  const [universities, setUniversities] = useState<UniversityItem[]>([]);
  const [loadingUniversities, setLoadingUniversities] = useState(false);
  const [universitiesError, setUniversitiesError] = useState<ClientApiError | null>(null);
  const [universityId, setUniversityId] = useState("");
  const [studentCode, setStudentCode] = useState("");
  const [consentGrantedLocally, setConsentGrantedLocally] = useState(false);
  const [consentRequiredByServer, setConsentRequiredByServer] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [savingFallback, setSavingFallback] = useState(false);
  const [fallbackError, setFallbackError] = useState<ClientApiError | null>(null);
  const [universityFieldError, setUniversityFieldError] = useState<string | null>(null);
  const [studentCodeFieldError, setStudentCodeFieldError] = useState<string | null>(null);

  const effectiveTab: StudentIdentityTab = otpOnly ? "otp" : activeTab;
  const hasConsent =
    !consentRequiredByServer && (initialHasStudentCodeConsent || consentGrantedLocally);

  const inFlightRef = useRef(false);
  const otpTabRef = useRef<HTMLButtonElement | null>(null);
  const fallbackTabRef = useRef<HTMLButtonElement | null>(null);

  const tabBaseId = useId();
  const selectId = useId();
  const selectErrorId = `${selectId}-error`;
  const consentId = useId();
  const otpInputId = useId();

  // Gửi xong thì nút Gửi bị khóa để đếm ngược, focus trên nút sẽ rơi ra ngoài hộp thoại.
  useEffect(() => {
    if (otpSentCount > 0) document.getElementById(otpInputId)?.focus();
  }, [otpInputId, otpSentCount]);

  // Bộ đếm ngược thời gian gửi lại mã OTP (60 giây hoặc retryAfterSeconds khi 429).
  useEffect(() => {
    if (resendSeconds <= 0) return undefined;
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  const loadUniversityList = useCallback(async () => {
    setLoadingUniversities(true);
    setUniversitiesError(null);
    try {
      const list = await listUniversities();
      setUniversities(list);
    } catch (error) {
      setUniversitiesError(
        isClientApiError(error)
          ? error
          : new ClientApiError({
              statusCode: 0,
              errorCode: "UNKNOWN_ERROR",
              message: "Không tải được danh sách trường thành viên.",
              hint: "Bấm Thử lại để tải danh sách trường.",
            }),
      );
    } finally {
      setLoadingUniversities(false);
    }
  }, []);

  // Chỉ tải danh sách trường khi mở hộp thoại và cần tab Cách 2.
  useEffect(() => {
    if (!open || otpOnly || effectiveTab !== "fallback" || universities.length > 0)
      return undefined;
    const controller = new AbortController();
    void listUniversities({ signal: controller.signal })
      .then((list) => {
        if (controller.signal.aborted) return;
        setUniversities(list);
        setUniversitiesError(null);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setUniversitiesError(
          isClientApiError(error)
            ? error
            : new ClientApiError({
                statusCode: 0,
                errorCode: "UNKNOWN_ERROR",
                message: "Không tải được danh sách trường thành viên.",
                hint: "Bấm Thử lại để tải danh sách trường.",
              }),
        );
      });
    return () => controller.abort();
  }, [open, otpOnly, effectiveTab, universities.length]);

  const busy = sendingOtp || verifyingOtp || savingFallback;

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (otpOnly) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const nextTab: StudentIdentityTab = effectiveTab === "otp" ? "fallback" : "otp";
    setActiveTab(nextTab);
    if (nextTab === "otp") otpTabRef.current?.focus();
    else fallbackTabRef.current?.focus();
  }

  async function handleRequestOtp() {
    if (inFlightRef.current || busy) return;
    const trimmedEmail = schoolEmail.trim();
    setOtpError(null);
    setEmailFieldError(null);
    setOtpNotice(null);

    if (trimmedEmail === "" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setEmailFieldError(
        "Nhập địa chỉ email trường Đại học Đà Nẵng hợp lệ (ví dụ sv@sv1.dut.udn.vn).",
      );
      return;
    }

    inFlightRef.current = true;
    setSendingOtp(true);
    try {
      const response = await requestSchoolEmailOtp(trimmedEmail);
      setOtpSentToEmail(trimmedEmail);
      setOtpSentCount((count) => count + 1);
      setOtpCode("");
      setOtpFieldError(null);
      setResendSeconds(response.resendAfterSeconds);
      const validMinutes = Math.max(Math.round(response.expiresInSeconds / 60), 1);
      setOtpNotice(
        `Mã OTP 6 số đã được gửi tới ${trimmedEmail}. Mã có hiệu lực trong ${validMinutes} phút.`,
      );
    } catch (error) {
      if (isClientApiError(error)) {
        if (error.errorCode === "RATE_LIMITED" && error.retryAfterSeconds !== null) {
          setResendSeconds(error.retryAfterSeconds);
        }
        if (error.errorCode === "SCHOOL_EMAIL_DOMAIN_NOT_ALLOWED") {
          setEmailFieldError("Tên miền email chưa thuộc danh sách trường Đại học Đà Nẵng.");
        }
        setOtpError(error);
      } else {
        setOtpError(
          new ClientApiError({
            statusCode: 0,
            errorCode: "NETWORK_ERROR",
            message: "Không gửi được mã OTP.",
            hint: "Kiểm tra kết nối mạng rồi thử lại.",
          }),
        );
      }
    } finally {
      inFlightRef.current = false;
      setSendingOtp(false);
    }
  }

  async function handleVerifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current || busy) return;
    setOtpError(null);
    setOtpFieldError(null);

    const targetEmail = (otpSentToEmail ?? schoolEmail).trim();
    const cleanedCode = otpCode.trim();
    if (targetEmail === "") {
      setEmailFieldError("Nhập địa chỉ email trường Đại học Đà Nẵng trước khi xác nhận.");
      return;
    }
    if (!/^\d{6}$/.test(cleanedCode)) {
      setOtpFieldError("Mã OTP phải gồm đúng 6 chữ số.");
      return;
    }

    inFlightRef.current = true;
    setVerifyingOtp(true);
    try {
      const verified = await verifySchoolEmailOtp({ schoolEmail: targetEmail, code: cleanedCode });
      if (verified.systemRole === "STAFF") {
        // Email cán bộ đổi tài khoản sang giảng viên (ADR-57), nên màn lập đội không còn dùng được.
        router.replace("/lecturer");
        router.refresh();
        return;
      }
      onCompleted({
        verificationStatus: verified.verificationStatus,
        universityId: verified.universityId,
        schoolEmail: verified.schoolEmail,
      });
      onClose();
    } catch (error) {
      if (isClientApiError(error)) {
        if (error.errorCode === "OTP_MAX_ATTEMPTS") {
          setOtpCode("");
        }
        if (
          error.errorCode === "OTP_INVALID_OR_EXPIRED" ||
          error.errorCode === "OTP_MAX_ATTEMPTS"
        ) {
          setOtpFieldError("Kiểm tra lại mã OTP hoặc gửi mã mới.");
        }
        setOtpError(error);
      } else {
        setOtpError(
          new ClientApiError({
            statusCode: 0,
            errorCode: "NETWORK_ERROR",
            message: "Không xác nhận được mã OTP.",
            hint: "Kiểm tra kết nối mạng rồi thử lại.",
          }),
        );
      }
    } finally {
      inFlightRef.current = false;
      setVerifyingOtp(false);
    }
  }

  async function handleSubmitFallback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current || busy) return;
    setFallbackError(null);
    setUniversityFieldError(null);
    setStudentCodeFieldError(null);

    let hasInvalid = false;
    if (universityId === "") {
      setUniversityFieldError("Chọn trường thành viên Đại học Đà Nẵng của bạn.");
      hasInvalid = true;
    }
    const trimmedCode = studentCode.trim();
    if (trimmedCode === "") {
      setStudentCodeFieldError("Nhập Mã số sinh viên.");
      hasInvalid = true;
    } else if (trimmedCode.length > STUDENT_CODE_MAX_LENGTH) {
      setStudentCodeFieldError(`Mã số sinh viên tối đa ${STUDENT_CODE_MAX_LENGTH} ký tự.`);
      hasInvalid = true;
    }
    if (!hasConsent && !consentChecked) {
      hasInvalid = true;
    }
    if (hasInvalid) return;

    inFlightRef.current = true;
    setSavingFallback(true);
    try {
      if (!hasConsent) {
        await grantDataConsents(["STUDENT_CODE"]);
        setConsentGrantedLocally(true);
        setConsentRequiredByServer(false);
      }
      const updated = await updateStudentIdentity({
        universityId,
        studentCode: trimmedCode,
      });
      onCompleted({
        verificationStatus: updated.verificationStatus,
        universityId: updated.universityId,
      });
      onClose();
    } catch (error) {
      if (isClientApiError(error)) {
        if (error.errorCode === "CONSENT_REQUIRED") {
          setConsentGrantedLocally(false);
          setConsentRequiredByServer(true);
        }
        if (error.errorCode === "VALIDATION_ERROR") {
          for (const issue of error.fieldErrors) {
            if (issue.field === "universityId") setUniversityFieldError(issue.message);
            if (issue.field === "studentCode") setStudentCodeFieldError(issue.message);
          }
        }
        setFallbackError(error);
      } else {
        setFallbackError(
          new ClientApiError({
            statusCode: 0,
            errorCode: "NETWORK_ERROR",
            message: "Không lưu được thông tin trường và MSSV.",
            hint: "Kiểm tra kết nối mạng rồi thử lại.",
          }),
        );
      }
    } finally {
      inFlightRef.current = false;
      setSavingFallback(false);
    }
  }

  const sendOtpDisabledReason =
    resendSeconds > 0
      ? `Chờ ${formatRetryAfterDuration(resendSeconds)} để gửi lại mã.`
      : schoolEmail.trim() === ""
        ? "Nhập email trường trước."
        : undefined;

  const verifyOtpDisabledReason =
    otpSentToEmail === null
      ? "Gửi mã OTP trước."
      : !/^\d{6}$/.test(otpCode.trim())
        ? "Nhập đủ 6 chữ số."
        : undefined;

  const fallbackSubmitDisabledReason = loadingUniversities
    ? "Đang tải danh sách trường."
    : universityId === ""
      ? "Chọn trường trước."
      : studentCode.trim() === ""
        ? "Nhập MSSV."
        : !hasConsent && !consentChecked
          ? "Đánh dấu đồng ý."
          : undefined;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      closeDisabled={busy}
      title="Xác minh sinh viên Đại học Đà Nẵng"
      description={
        contextReason ??
        "Hoàn thiện thông tin sinh viên một lần duy nhất để tạo đội, vào đội và kiểm tra điều kiện dự thi theo thể lệ."
      }
    >
      {!otpOnly && (
        <div
          role="tablist"
          aria-label="Cách xác minh sinh viên"
          onKeyDown={handleTabKeyDown}
          className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-surface-sunken p-1"
        >
          <button
            ref={otpTabRef}
            id={`${tabBaseId}-tab-otp`}
            type="button"
            role="tab"
            aria-selected={effectiveTab === "otp"}
            aria-controls={`${tabBaseId}-panel-otp`}
            tabIndex={effectiveTab === "otp" ? 0 : -1}
            onClick={() => setActiveTab("otp")}
            className={
              effectiveTab === "otp"
                ? "min-h-touch rounded-md bg-surface px-3 py-2 text-sm font-semibold text-primary shadow-sm"
                : "min-h-touch rounded-md px-3 py-2 text-sm font-medium text-muted hover:text-text"
            }
          >
            Cách 1 · Email trường
          </button>
          <button
            ref={fallbackTabRef}
            id={`${tabBaseId}-tab-fallback`}
            type="button"
            role="tab"
            aria-selected={effectiveTab === "fallback"}
            aria-controls={`${tabBaseId}-panel-fallback`}
            tabIndex={effectiveTab === "fallback" ? 0 : -1}
            onClick={() => setActiveTab("fallback")}
            className={
              effectiveTab === "fallback"
                ? "min-h-touch rounded-md bg-surface px-3 py-2 text-sm font-semibold text-primary shadow-sm"
                : "min-h-touch rounded-md px-3 py-2 text-sm font-medium text-muted hover:text-text"
            }
          >
            Cách 2 · Trường + MSSV
          </button>
        </div>
      )}

      {effectiveTab === "otp" ? (
        <form
          id={`${tabBaseId}-panel-otp`}
          role={otpOnly ? undefined : "tabpanel"}
          aria-labelledby={otpOnly ? undefined : `${tabBaseId}-tab-otp`}
          onSubmit={(event) => {
            void handleVerifyOtp(event);
          }}
          noValidate
          className="flex flex-col gap-4 pt-1"
        >
          <p className="text-sm text-muted">
            Xác minh bằng email trường Đại học Đà Nẵng (Google Workspace hoặc Microsoft 365) để nhận
            ngay huy hiệu <strong className="font-semibold text-text">Đã xác thực trường</strong>.
          </p>

          <div className="flex flex-col gap-2.5">
            <TextField
              label="Email trường Đại học Đà Nẵng"
              type="email"
              required
              autoComplete="email"
              placeholder="102210001@sv1.dut.udn.vn"
              hint="Dùng email chính thức do trường thành viên Đại học Đà Nẵng cấp."
              value={schoolEmail}
              error={emailFieldError}
              disabled={busy}
              onChange={(event) => {
                setSchoolEmail(event.target.value);
                setEmailFieldError(null);
                setOtpError(null);
              }}
            />
            <div>
              <Button
                variant="primary"
                size="sm"
                loading={sendingOtp}
                disabledReason={sendOtpDisabledReason}
                onClick={() => {
                  void handleRequestOtp();
                }}
              >
                {otpSentToEmail !== null ? "Gửi lại mã OTP" : "Gửi mã OTP"}
              </Button>
            </div>
          </div>

          {otpNotice !== null && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-start gap-2.5 rounded-md border border-info/30 bg-info-subtle p-3.5 text-sm text-info"
            >
              <Icon name="info" className="mt-0.5" />
              <span>{otpNotice}</span>
            </div>
          )}

          {otpSentToEmail !== null && (
            <TextField
              id={otpInputId}
              label="Mã OTP 6 số trong email"
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="Nhập 6 chữ số"
              hint="Kiểm tra cả hộp thư Spam nếu chưa thấy sau 1 phút."
              value={otpCode}
              error={otpFieldError}
              disabled={busy}
              inputClassName="font-mono tracking-[0.2em]"
              onChange={(event) => {
                const digitsOnly = event.target.value.replace(/\D+/g, "").slice(0, 6);
                setOtpCode(digitsOnly);
                setOtpFieldError(null);
              }}
            />
          )}

          {otpError !== null && (
            <ErrorAlert
              message={otpError.message}
              hint={otpError.hint}
              correlationId={otpError.correlationId}
              onRetry={
                otpError.errorCode === "NETWORK_ERROR"
                  ? () => {
                      void handleRequestOtp();
                    }
                  : undefined
              }
            />
          )}

          {otpError?.errorCode === "UNAUTHENTICATED" && (
            <Link
              href={{ pathname: "/login" }}
              className="inline-flex min-h-touch w-fit items-center font-medium text-primary underline underline-offset-4"
            >
              Đăng nhập lại
            </Link>
          )}

          {!otpOnly && otpError?.errorCode === "SCHOOL_EMAIL_DOMAIN_NOT_ALLOWED" && (
            <Button
              variant="text"
              size="sm"
              onClick={() => setActiveTab("fallback")}
              className="w-fit px-0"
            >
              Chưa có email trường? Chuyển sang khai báo Trường + MSSV
            </Button>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <Button
              variant="secondary"
              disabledReason={busy ? "Đang xử lý" : undefined}
              onClick={onClose}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              variant="cta"
              loading={verifyingOtp}
              disabledReason={verifyOtpDisabledReason}
            >
              Xác nhận mã
            </Button>
          </div>
        </form>
      ) : (
        <form
          id={`${tabBaseId}-panel-fallback`}
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-tab-fallback`}
          onSubmit={(event) => {
            void handleSubmitFallback(event);
          }}
          noValidate
          className="flex flex-col gap-4 pt-1"
        >
          <p className="text-sm text-muted">
            Dùng khi bạn chưa có email trường. Sau khi lưu, bạn có thể tạo hoặc vào đội ngay. Ban tổ
            chức hoặc Quản trị viên sẽ kiểm tra thông tin trong 1–2 ngày làm việc.
          </p>

          {loadingUniversities ? (
            <LoadingSkeleton
              variant="lines"
              count={2}
              label="Đang tải danh sách trường thành viên"
            />
          ) : universitiesError !== null ? (
            <ErrorAlert
              title="Không tải được danh sách trường"
              message={universitiesError.message}
              hint={universitiesError.hint}
              correlationId={universitiesError.correlationId}
              onRetry={() => void loadUniversityList()}
            />
          ) : (
            <div className="flex flex-col gap-1">
              <label htmlFor={selectId} className="font-medium text-text">
                Trường thành viên Đại học Đà Nẵng
                <span aria-hidden="true" className="text-danger">
                  {" *"}
                </span>
              </label>
              <select
                id={selectId}
                required
                value={universityId}
                disabled={busy}
                aria-invalid={universityFieldError !== null || undefined}
                aria-describedby={universityFieldError !== null ? selectErrorId : undefined}
                onChange={(event) => {
                  setUniversityId(event.target.value);
                  setUniversityFieldError(null);
                  setFallbackError(null);
                }}
                className={
                  universityFieldError !== null
                    ? "min-h-touch w-full rounded-md border-2 border-danger bg-surface px-3 text-base text-text disabled:cursor-not-allowed disabled:bg-surface-sunken"
                    : "min-h-touch w-full rounded-md border border-border-control bg-surface px-3 text-base text-text hover:border-primary focus:border-primary disabled:cursor-not-allowed disabled:bg-surface-sunken"
                }
              >
                <option value="">Chọn trường thành viên…</option>
                {universities.map((uni) => (
                  <option key={uni.id} value={uni.id}>
                    {uni.code} — {uni.name}
                  </option>
                ))}
              </select>
              {universityFieldError !== null && (
                <p
                  id={selectErrorId}
                  aria-live="polite"
                  className="flex items-start gap-1 text-sm text-danger"
                >
                  <Icon name="alert" className="mt-1" />
                  <span>{universityFieldError}</span>
                </p>
              )}
            </div>
          )}

          <TextField
            label="Mã số sinh viên"
            required
            maxLength={STUDENT_CODE_MAX_LENGTH}
            placeholder="Ví dụ: 102210001"
            hint="Nhập đúng MSSV trên thẻ sinh viên để được kiểm tra nhanh."
            value={studentCode}
            error={studentCodeFieldError}
            disabled={busy}
            onChange={(event) => {
              setStudentCode(event.target.value);
              setStudentCodeFieldError(null);
              setFallbackError(null);
            }}
          />

          {!hasConsent && (
            <div className="rounded-md border border-border bg-surface-sunken p-3.5">
              <label
                htmlFor={consentId}
                className="flex min-h-touch cursor-pointer items-start gap-3 text-sm text-text"
              >
                <input
                  id={consentId}
                  type="checkbox"
                  checked={consentChecked}
                  disabled={busy}
                  onChange={(event) => {
                    setConsentChecked(event.target.checked);
                    setFallbackError(null);
                  }}
                  className="mt-0.5 size-5 shrink-0 rounded-sm border-border-control accent-primary"
                />
                <span>
                  Tôi đồng ý cho UD_NEXUS lưu trữ và đối chiếu Mã số sinh viên nhằm xác minh tư cách
                  sinh viên Đại học Đà Nẵng theo quy định bảo vệ dữ liệu cá nhân.
                  <span aria-hidden="true" className="text-danger">
                    {" *"}
                  </span>
                </span>
              </label>
            </div>
          )}

          {fallbackError !== null && (
            <ErrorAlert
              message={fallbackError.message}
              hint={fallbackError.hint}
              correlationId={fallbackError.correlationId}
            />
          )}

          {fallbackError?.errorCode === "UNAUTHENTICATED" && (
            <Link
              href={{ pathname: "/login" }}
              className="inline-flex min-h-touch w-fit items-center font-medium text-primary underline underline-offset-4"
            >
              Đăng nhập lại
            </Link>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <Button
              variant="secondary"
              disabledReason={busy ? "Đang xử lý" : undefined}
              onClick={onClose}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              variant="cta"
              loading={savingFallback}
              disabledReason={fallbackSubmitDisabledReason}
            >
              Lưu thông tin sinh viên
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
