import { logDiagnostic } from "@/lib/api/telemetry";
import { readS3Object } from "@/lib/competitions/storage";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CERTIFICATE_CHECK_TIMEOUT_MS = 2_000;

export function isCertificatePng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((byte, offset) => bytes[offset] === byte);
}

/** Khi liệt kê chỉ đọc chữ ký PNG, khi tải mới đọc toàn bộ ảnh. */
export async function readCertificatePng(
  key: string,
  mode: "prefix" | "full",
  signal?: AbortSignal,
) {
  if (!key.trim() || key.split("/").some((segment) => segment === "." || segment === "..")) {
    return null;
  }
  const range = mode === "prefix" ? `bytes=0-${PNG_SIGNATURE.length - 1}` : undefined;
  const response = await readS3Object(key, { range, signal, cache: "no-store", redirect: "error" });
  if ([403, 404, 416].includes(response.status)) {
    await response.body?.cancel();
    return null;
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Không thể đọc chứng nhận từ kho lưu trữ (HTTP ${response.status}).`);
  }

  if (mode === "prefix" && response.status !== 206) {
    await response.body?.cancel();
    throw new Error("Kho lưu trữ không trả khoảng byte được yêu cầu của chứng nhận.");
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  return isCertificatePng(bytes) ? bytes : null;
}

/** Trạng thái chứng nhận chỉ bổ sung cho kết quả đã công bố. */
export async function isCertificateAvailable(key: string, correlationId: string): Promise<boolean> {
  try {
    const signal = AbortSignal.timeout(CERTIFICATE_CHECK_TIMEOUT_MS);
    return (await readCertificatePng(key, "prefix", signal)) !== null;
  } catch (error) {
    logDiagnostic("Không thể kiểm tra chứng nhận khi liệt kê kết quả của đội.", {
      level: "warn",
      correlationId,
      error,
    });
    return false;
  }
}
