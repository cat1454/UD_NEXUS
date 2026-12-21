export interface ApiProblem {
  readonly code?: string;
  readonly message: string;
  readonly hint: string;
  readonly correlationId?: string;
}

export type ApiCallResult<T> =
  | {
      readonly ok: true;
      readonly status: number;
      readonly data: T;
      readonly serverDate?: string | null;
    }
  | { readonly ok: false; readonly status: number; readonly problem: ApiProblem };

export interface PaginationMeta {
  readonly page: number;
  readonly size: number;
  readonly total: number;
  readonly totalPages: number;
}

const DEFAULT_ERROR_MESSAGE = "Không thể thực hiện yêu cầu.";
const DEFAULT_ERROR_HINT = "Kiểm tra lại thông tin hoặc tải lại trang rồi thử lại.";

export const CSRF_NETWORK_PROBLEM: ApiProblem = {
  code: "NETWORK_ERROR",
  message: "Không thể kết nối tới máy chủ để lấy mã bảo mật CSRF.",
  hint: "Kiểm tra kết nối mạng rồi thử lại. Thao tác chưa được gửi tới máy chủ.",
};

export const REQUEST_NETWORK_PROBLEM: ApiProblem = {
  code: "NETWORK_ERROR",
  message: "Mất kết nối tới máy chủ khi xử lý yêu cầu.",
  hint: "Kiểm tra kết nối mạng. Nếu bạn vừa gửi quyết định, hãy kiểm tra lại trạng thái mới nhất của danh sách trước khi thử lại để tránh ghi nhận trùng lặp.",
};

export function parseProblemBody(body: unknown): ApiProblem {
  if (typeof body !== "object" || body === null) {
    return { message: DEFAULT_ERROR_MESSAGE, hint: DEFAULT_ERROR_HINT };
  }
  const record = body as Record<string, unknown>;
  const code =
    typeof record.code === "string" && record.code.trim() !== ""
      ? record.code
      : typeof record.errorCode === "string" && record.errorCode.trim() !== ""
        ? record.errorCode
        : undefined;
  const message =
    typeof record.message === "string" && record.message.trim() !== ""
      ? record.message
      : DEFAULT_ERROR_MESSAGE;
  const hint =
    typeof record.hint === "string" && record.hint.trim() !== "" ? record.hint : DEFAULT_ERROR_HINT;
  const correlationId =
    typeof record.correlationId === "string" && record.correlationId.trim() !== ""
      ? record.correlationId
      : undefined;
  return { code, message, hint, correlationId };
}

type CsrfFetchResult =
  | { readonly ok: true; readonly token: string }
  | { readonly ok: false; readonly status: number; readonly problem: ApiProblem };

async function fetchSessionCsrfResult(): Promise<CsrfFetchResult> {
  let response: Response;
  try {
    response = await fetch("/api/v1/auth/session", {
      cache: "no-store",
      headers: { accept: "application/json" },
    });
  } catch {
    return { ok: false, status: 0, problem: CSRF_NETWORK_PROBLEM };
  }

  if (!response.ok) {
    return {
      ok: false,
      status: response.status === 401 ? 401 : response.status,
      problem: {
        code: "UNAUTHENTICATED",
        message: "Phiên đăng nhập đã hết hạn hoặc thiếu mã bảo mật CSRF.",
        hint: "Vui lòng tải lại trang hoặc đăng nhập lại rồi thử lại.",
      },
    };
  }

  const body = (await response.json().catch(() => null)) as { csrfToken?: unknown } | null;
  if (body === null || typeof body.csrfToken !== "string" || body.csrfToken.trim() === "") {
    return {
      ok: false,
      status: 401,
      problem: {
        code: "UNAUTHENTICATED",
        message: "Phiên đăng nhập đã hết hạn hoặc thiếu mã bảo mật CSRF.",
        hint: "Vui lòng tải lại trang hoặc đăng nhập lại rồi thử lại.",
      },
    };
  }

  return { ok: true, token: body.csrfToken };
}

export async function fetchSessionCsrfToken(): Promise<string | null> {
  const result = await fetchSessionCsrfResult();
  return result.ok ? result.token : null;
}

async function readJsonSafe(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export async function requestPortalJson<T>(
  url: string,
  init: {
    readonly method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    readonly body?: unknown;
    readonly requireCsrf?: boolean;
  } = {},
): Promise<ApiCallResult<T>> {
  const method = init.method ?? "GET";
  const needsCsrf = init.requireCsrf ?? method !== "GET";
  const headers: Record<string, string> = { accept: "application/json" };

  if (needsCsrf) {
    const csrfResult = await fetchSessionCsrfResult();
    if (!csrfResult.ok) {
      return {
        ok: false,
        status: csrfResult.status,
        problem: csrfResult.problem,
      };
    }
    headers["x-csrf-token"] = csrfResult.token;
  }

  let bodyString: string | undefined;
  if (init.body !== undefined) {
    headers["content-type"] = "application/json";
    bodyString = JSON.stringify(init.body);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      cache: "no-store",
      headers,
      body: bodyString,
    });
  } catch {
    return {
      ok: false,
      status: 0,
      problem: REQUEST_NETWORK_PROBLEM,
    };
  }

  const payload = await readJsonSafe(response);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      problem: parseProblemBody(payload),
    };
  }

  return {
    ok: true,
    status: response.status,
    data: payload as T,
    serverDate: response.headers.get("X-Server-Time") ?? response.headers.get("Date"),
  };
}
