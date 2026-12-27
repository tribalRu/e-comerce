// /payments — платёжные инструменты и курсы валют.

import { ensureAdminPage } from "@/lib/require-admin-page";
import { PaymentsView } from "./payments-view";

export const dynamic = "force-dynamic";

export default async function PaymentsPage() {
  await ensureAdminPage();
  return <PaymentsView />;
}
