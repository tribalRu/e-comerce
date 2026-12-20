// /orders/[id] - карточка заказа отдельной страницей.
// Вход тот же, что у админки: действующая cookie km_admin, иначе - на "/".

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE, verifyAdminSessionToken } from "@/lib/admin-auth";
import { OrderView } from "./order-view";

export const dynamic = "force-dynamic";

export default async function OrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token || !verifyAdminSessionToken(token)) redirect("/");
  const { id } = await params;
  return <OrderView orderId={id} />;
}
