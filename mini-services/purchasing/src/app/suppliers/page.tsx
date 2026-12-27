// /suppliers — справочник поставщиков.

import { ensureAdminPage } from "@/lib/require-admin-page";
import { DirectoryView } from "@/components/directory-view";

export const dynamic = "force-dynamic";

export default async function SuppliersPage() {
  await ensureAdminPage();
  return <DirectoryView kind="suppliers" />;
}
