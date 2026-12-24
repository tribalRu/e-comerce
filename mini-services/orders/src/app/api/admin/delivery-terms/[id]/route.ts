// PATCH  /api/admin/delivery-terms/[id] - ручная правка строки справочника.
// DELETE /api/admin/delivery-terms/[id] - удалить строку.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { normalizePlace } from "@/lib/delivery-terms";
import { listDeliveryTerms, termSchema } from "@/lib/delivery-terms-admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const patchSchema = termSchema
  .partial()
  .refine((value) => Object.values(value).some((item) => item !== undefined), "Нет изменений");

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Неверные данные срока" },
      { status: 400 },
    );
  }
  const { id } = await params;
  const existing = await db.deliveryTerm.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Срок не найден" }, { status: 404 });

  const data = parsed.data;
  const carrier = data.carrier ?? existing.carrier;
  const region = data.region ?? existing.region;
  const city = data.city ?? existing.city;
  const cityKey = normalizePlace(city);
  const regionKey = normalizePlace(region);

  const others = await db.deliveryTerm.findMany({ where: { carrier, NOT: { id } } });
  const collision = others.some(
    (row) => normalizePlace(row.city) === cityKey && normalizePlace(row.region) === regionKey,
  );
  if (collision) {
    return NextResponse.json({ error: "Такая строка уже есть в справочнике" }, { status: 409 });
  }

  await db.deliveryTerm.update({
    where: { id },
    data: {
      carrier,
      region,
      city,
      ...(data.days !== undefined ? { days: data.days } : {}),
      source: "manual",
      samples: 0,
    },
  });
  return NextResponse.json(
    { terms: await listDeliveryTerms() },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id } = await params;
  const removed = await db.deliveryTerm.deleteMany({ where: { id } });
  if (removed.count === 0) {
    return NextResponse.json({ error: "Срок не найден" }, { status: 404 });
  }
  return NextResponse.json(
    { terms: await listDeliveryTerms() },
    { headers: { "cache-control": "no-store" } },
  );
}
