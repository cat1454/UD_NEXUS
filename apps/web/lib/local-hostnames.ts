/** Tên máy cục bộ, dùng để chỉ cho phép vài tính năng dev khi WEB_ORIGIN là localhost. */
export const LOCAL_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);
