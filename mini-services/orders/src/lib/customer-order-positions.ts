// Сводка позиций из оплаченных/предоплаченных заказов покупателей с сайта
// (подтверждённые статусы жизненного цикла заказа). Неоплаченные новые заказы
// и отменённые без предоплаты не учитываются. Позиции группируются по товару.

import { db } from "@/lib/db";
import { parseOrderSourceCodes, sourceCodeOrder } from "@/lib/order-codes";

const CONFIRMED_ORDER_STATUSES = [
  "prepayment",
  "paid",
  "ordered",
  "ready",
  "shipped",
  "delivered",
] as const;

export interface CustomerOrderCode {
  key: string;
  label: string;
  values: string[];
}

export interface CustomerOrderPosition {
  productId: number;
  name: string;
  codes: CustomerOrderCode[];
  quantity: number;
}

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

export async function listCustomerOrderPositions(): Promise<CustomerOrderPosition[]> {
  const orders = await db.order.findMany({
    where: {
      OR: [
        { status: { in: [...CONFIRMED_ORDER_STATUSES] } },
        { paidAmount: { gt: 0 } },
        { status: "cancelled", prepaymentExpected: { gt: 0 } },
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

  return [...positions.values()]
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
}
