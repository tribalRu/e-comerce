// /payments/[id] — история операций платёжного инструмента.

import { ensureAdminPage } from "@/lib/require-admin-page";
import { PaymentAccountHistoryView } from "./payment-account-history-view";

export const dynamic = "force-dynamic";

export default async function PaymentAccountHistoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await ensureAdminPage();
  const { id } = await params;
  return <PaymentAccountHistoryView accountId={id} />;
}
