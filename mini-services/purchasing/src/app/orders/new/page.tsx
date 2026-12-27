// /orders/new — отдельная страница создания заказа поставщику.

import { ensureAdminPage } from "@/lib/require-admin-page";
import { NewOrderView } from "./new-order-view";

export const dynamic = "force-dynamic";

export default async function NewOrderPage() {
  await ensureAdminPage();
  return <NewOrderView />;
}
