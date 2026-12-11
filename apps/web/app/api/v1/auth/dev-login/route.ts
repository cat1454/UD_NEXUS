import { apiRoute } from "@/lib/api/route";
import { defaultAuthDeps } from "@/lib/auth/deps";
import { createDevLoginHandler, createListDevAccountsHandler } from "@/lib/auth/dev-login";
import { devLoginEndpoint, listDevAccountsEndpoint } from "@/lib/auth/endpoints";

// Đăng nhập giả lập (T-014); production và staging trả 404.
export const GET = apiRoute(listDevAccountsEndpoint, createListDevAccountsHandler(defaultAuthDeps));
export const POST = apiRoute(devLoginEndpoint, createDevLoginHandler(defaultAuthDeps));
