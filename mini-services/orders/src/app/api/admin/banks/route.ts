// GET  /api/admin/banks - справочник банков для платежей (порядок добавления).
// POST /api/admin/banks - добавить банк: { name }.
// Список общий для всех заказов; платежи хранят название строкой.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { isAdminRequest, requireAdmin } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function banks(): Promise<NextResponse> {
  const list = await db.paymentBank.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
  return NextResponse.json({ banks: list }, { headers: { "cache-control": "no-store" } });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isAdminAllowed(request)) return publicEdgeNotFound();
  if (!isAdminRequest(request)) {
    return NextResponse.json(
      { error: "Требуется авторизация администратора" },
      { status: 401 },
    );
  }
  return banks();
}

const createSchema = z.object({
  name: z.string().trim().min(1, "Укажите название банка").max(60, "Слишком длинное название"),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Неверные данные банка" },
      { status: 400 },
    );
  }
  const existing = await db.paymentBank.findUnique({ where: { name: parsed.data.name } });
  if (existing) {
    return NextResponse.json({ error: "Такой банк уже есть в списке" }, { status: 409 });
  }
  await db.paymentBank.create({ data: { name: parsed.data.name } });
  return banks();
}
