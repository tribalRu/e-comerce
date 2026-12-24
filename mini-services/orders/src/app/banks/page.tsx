// /banks - настраиваемый справочник банков для платежей.
// Вход тот же, что у админки: действующая cookie km_admin, иначе - на "/".

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE, verifyAdminSessionToken } from "@/lib/admin-auth";
import { BanksView } from "./banks-view";

export const dynamic = "force-dynamic";

export default async function BanksPage() {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token || !verifyAdminSessionToken(token)) redirect("/");
  return <BanksView />;
}
