// /forwarders — справочник форвардеров.

import { ensureAdminPage } from "@/lib/require-admin-page";
import { DirectoryView } from "@/components/directory-view";

export const dynamic = "force-dynamic";

export default async function ForwardersPage() {
  await ensureAdminPage();
  return <DirectoryView kind="forwarders" />;
}
