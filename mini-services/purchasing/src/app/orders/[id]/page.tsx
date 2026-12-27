// /orders/[id] — карточка заказа поставщику.

import { ensureAdminPage } from "@/lib/require-admin-page";
import { OrderDetailView } from "./order-detail-view";

export const dynamic = "force-dynamic";

export default async function OrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await ensureAdminPage();
  const { id } = await params;
  return <OrderDetailView orderId={id} />;
}
