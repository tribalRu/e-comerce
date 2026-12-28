// /payments/[id] — история операций платёжного инструмента.

import { ensureAdminPage } from "@/lib/require-admin-page";
import { PaymentAccountHistoryView } from "./payment-account-history-view";

export const dynamic = "force-dynamic";

export default async function PaymentAccountHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ badge?: string }>;
}) {
  await ensureAdminPage();
  const { id } = await params;
  const { badge } = await searchParams;
  return (
    <PaymentAccountHistoryView
      accountId={id}
      initialBadge={badge === "paypal" ? "paypal" : "all"}
    />
  );
}
