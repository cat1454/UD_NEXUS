import { cookies } from "next/headers";
import { cache } from "react";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { getPrisma } from "@/lib/db";
import { loadShellContext } from "./viewer";

// React cache chỉ gộp lượt đọc trong cùng request, không dùng chung giữa tài khoản.
export const getShellContext = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? loadShellContext(getPrisma(), token, new Date()) : null;
});

export async function getViewer() {
  return (await getShellContext())?.viewer ?? null;
}
