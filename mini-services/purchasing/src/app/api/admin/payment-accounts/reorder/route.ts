// PUT /api/admin/payment-accounts/reorder — сохранить порядок карточек.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminWriteGuard,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { reorderPaymentAccounts } from "@/lib/payment-accounts";
import { reorderPaymentAccountsSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PUT(request: NextRequest): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;

  const raw = await readAdminJson(request);
  if (!raw.ok) return raw.response;
  const validated = validateAdmin(reorderPaymentAccountsSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const accounts = await reorderPaymentAccounts(validated.data.ids);
    return NextResponse.json({ accounts });
  } catch (error) {
    return adminFailure(error, "PUT /api/admin/payment-accounts/reorder");
  }
}
