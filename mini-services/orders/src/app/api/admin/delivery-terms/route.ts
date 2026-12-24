// GET  /api/admin/delivery-terms - справочник сроков доставки по областям/городам.
// POST /api/admin/delivery-terms - добавить/обновить строку вручную.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isAdminRequest, requireAdmin } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import { normalizePlace } from "@/lib/delivery-terms";
import { listDeliveryTerms, termSchema } from "@/lib/delivery-terms-admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isAdminAllowed(request)) return publicEdgeNotFound();
  if (!isAdminRequest(request)) {
    return NextResponse.json(
      { error: "Требуется авторизация администратора" },
      { status: 401 },
    );
  }
  return NextResponse.json(
    { terms: await listDeliveryTerms() },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const parsed = termSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Неверные данные срока" },
      { status: 400 },
    );
  }
  const data = parsed.data;
  const cityKey = normalizePlace(data.city);
  const regionKey = normalizePlace(data.region);

  const existing = (await db.deliveryTerm.findMany({ where: { carrier: data.carrier } })).find(
    (row) =>
      normalizePlace(row.city) === cityKey && normalizePlace(row.region) === regionKey,
  );
  if (existing) {
    await db.deliveryTerm.update({
      where: { id: existing.id },
      data: { region: data.region, city: data.city, days: data.days, source: "manual", samples: 0 },
    });
  } else {
    await db.deliveryTerm.create({
      data: {
        carrier: data.carrier,
        region: data.region,
        city: data.city,
        days: data.days,
        source: "manual",
        samples: 0,
      },
    });
  }
  return NextResponse.json(
    { terms: await listDeliveryTerms() },
    { headers: { "cache-control": "no-store" } },
  );
}
