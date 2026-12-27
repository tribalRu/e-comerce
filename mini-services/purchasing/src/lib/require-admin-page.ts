// Проверка админской cookie на серверных страницах админки закупок.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE, verifyAdminSessionToken } from "@/lib/admin-auth";

export async function ensureAdminPage(): Promise<void> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token || !verifyAdminSessionToken(token)) redirect("/");
}
