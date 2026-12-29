// /customer-orders — подраздел «Заказы покупателей» в управлении заказами.
// Доступ только с cookie администратора orders (km_admin).

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE, verifyAdminSessionToken } from "@/lib/admin-auth";
import { CustomerOrdersView } from "./customer-orders-view";

export const dynamic = "force-dynamic";

export default async function CustomerOrdersPage() {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token || !verifyAdminSessionToken(token)) redirect("/");
  return <CustomerOrdersView />;
}
