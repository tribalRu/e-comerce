// /analytics - аналитика заказов в админке orders.
// Вход тот же, что у админки: действующая cookie km_admin, иначе - на "/".

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE, verifyAdminSessionToken } from "@/lib/admin-auth";
import { AnalyticsView } from "./analytics-view";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token || !verifyAdminSessionToken(token)) redirect("/");
  return <AnalyticsView />;
}
