// /orders/[id]/edit — редактирование заказа поставщику.

import { ensureAdminPage } from "@/lib/require-admin-page";
import { NewOrderView } from "../../new/new-order-view";

export const dynamic = "force-dynamic";

export default async function EditOrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await ensureAdminPage();
  const { id } = await params;
  return <NewOrderView orderId={id} />;
}
