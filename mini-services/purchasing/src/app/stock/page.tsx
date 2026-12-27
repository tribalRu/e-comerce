// /stock — остатки на складах и журнал изменений.

import { ensureAdminPage } from "@/lib/require-admin-page";
import { StockViewPage } from "./stock-view";

export const dynamic = "force-dynamic";

export default async function StockPage() {
  await ensureAdminPage();
  return <StockViewPage />;
}
