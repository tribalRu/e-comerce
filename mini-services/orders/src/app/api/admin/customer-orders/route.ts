// GET /api/admin/customer-orders — сводка позиций из заказов покупателей.
//
// Группировка по товару: английское название (nameOriginal, иначе name),
// объединённые коды площадок из sourceCodes и суммарное количество.
// Не учитываются только отменённые заказы без предоплаты (нет ни ожидаемой
// предоплаты, ни оплаченной суммы). Список отсортирован по алфавиту.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isAdminRequest } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import {
  parseOrderSourceCodes,
  sourceCodeOrder,
} from "@/lib/order-codes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface CodeBucket {
  label: string;
  values: Set<string>;
}

interface Aggregate {
  productId: number;
  name: string;
  hasOriginalName: boolean;
  quantity: number;
  codes: Map<string, CodeBucket>;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isAdminAllowed(request)) return publicEdgeNotFound();
  if (!isAdminRequest(request)) {
    return NextResponse.json(
      { error: "Требуется авторизация администратора" },
      { status: 401 },
    );
  }

  const orders = await db.order.findMany({
    where: {
      OR: [
        { status: { not: "cancelled" } },
        { prepaymentExpected: { gt: 0 } },
        { paidAmount: { gt: 0 } },
      ],
    },
    orderBy: { createdAt: "desc" },
    select: {
      items: {
        select: {
          productId: true,
          name: true,
          nameOriginal: true,
          sourceCodes: true,
          quantity: true,
        },
      },
    },
  });

  const positions = new Map<number, Aggregate>();
  for (const order of orders) {
    for (const item of order.items) {
      let position = positions.get(item.productId);
      if (!position) {
        position = {
          productId: item.productId,
          name: "",
          hasOriginalName: false,
          quantity: 0,
          codes: new Map(),
        };
        positions.set(item.productId, position);
      }
      position.quantity += item.quantity;

      const original = item.nameOriginal.trim();
      if (original && !position.hasOriginalName) {
        position.name = original;
        position.hasOriginalName = true;
      }
      if (!position.name) {
        const fallback = item.name.trim();
        if (fallback) position.name = fallback;
      }

      for (const code of parseOrderSourceCodes(item.sourceCodes)) {
        let bucket = position.codes.get(code.key);
        if (!bucket) {
          bucket = { label: code.label, values: new Set() };
          position.codes.set(code.key, bucket);
        }
        bucket.values.add(code.value);
      }
    }
  }

  const items = [...positions.values()]
    .map((position) => ({
      productId: position.productId,
      name: position.name || "—",
      codes: [...position.codes.entries()]
        .map(([key, bucket]) => ({
          key,
          label: bucket.label,
          values: [...bucket.values].sort((a, b) =>
            a.localeCompare(b, "en", { numeric: true, sensitivity: "base" }),
          ),
        }))
        .sort(
          (a, b) =>
            sourceCodeOrder(a.key) - sourceCodeOrder(b.key) ||
            a.key.localeCompare(b.key),
        ),
      quantity: position.quantity,
    }))
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, "en", { sensitivity: "base" }) ||
        a.productId - b.productId,
    );

  return NextResponse.json({ items }, { headers: { "cache-control": "no-store" } });
}
