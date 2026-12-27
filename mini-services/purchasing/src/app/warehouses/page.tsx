// /warehouses — справочник складов.

import { ensureAdminPage } from "@/lib/require-admin-page";
import { WarehousesView } from "./warehouses-view";

export const dynamic = "force-dynamic";

export default async function WarehousesPage() {
  await ensureAdminPage();
  return <WarehousesView />;
}
