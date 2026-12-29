// /customer-orders — подраздел «Заказы покупателей» в управлении закупками.

import { ensureAdminPage } from "@/lib/require-admin-page";
import { CustomerOrdersView } from "./customer-orders-view";

export const dynamic = "force-dynamic";

export default async function CustomerOrdersPage() {
  await ensureAdminPage();
  return <CustomerOrdersView />;
}
