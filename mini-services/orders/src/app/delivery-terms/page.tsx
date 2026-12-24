// /delivery-terms - справочник сроков доставки по областям/городам для ТК.
// Вход тот же, что у админки: действующая cookie km_admin, иначе - на "/".

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE, verifyAdminSessionToken } from "@/lib/admin-auth";
import { DeliveryTermsView } from "./delivery-terms-view";

export const dynamic = "force-dynamic";

export default async function DeliveryTermsPage() {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token || !verifyAdminSessionToken(token)) redirect("/");
  return <DeliveryTermsView />;
}
