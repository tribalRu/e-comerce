// /shipments — отслеживание поставок.

import { ensureAdminPage } from "@/lib/require-admin-page";
import { ShipmentsView } from "./shipments-view";

export const dynamic = "force-dynamic";

export default async function ShipmentsPage() {
  await ensureAdminPage();
  return <ShipmentsView />;
}
