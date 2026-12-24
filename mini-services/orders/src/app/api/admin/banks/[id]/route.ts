// DELETE /api/admin/banks/[id] - убрать банк из справочника.
// Записанные ранее платежи хранят название строкой и не меняются.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id } = await params;
  const removed = await db.paymentBank.deleteMany({ where: { id } });
  if (removed.count === 0) {
    return NextResponse.json({ error: "Банк не найден" }, { status: 404 });
  }
  const list = await db.paymentBank.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
  return NextResponse.json({ banks: list }, { headers: { "cache-control": "no-store" } });
}
