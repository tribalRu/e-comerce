// PUT    /api/purchasing/payment-accounts/[id] — редактировать инструмент.
// DELETE /api/purchasing/payment-accounts/[id] — удалить инструмент.

import { NextResponse, type NextRequest } from "next/server";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { deletePaymentAccount, updatePaymentAccount } from "@/lib/payment-accounts";
import { updatePaymentAccountSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(updatePaymentAccountSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const account = await updatePaymentAccount(id, validated.data);
    return NextResponse.json({ account });
  } catch (error) {
    return internalFailure(error, "PUT /api/purchasing/payment-accounts/[id]");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  try {
    const { id } = await context.params;
    await deletePaymentAccount(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return internalFailure(error, "DELETE /api/purchasing/payment-accounts/[id]");
  }
}
