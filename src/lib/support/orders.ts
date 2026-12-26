// Проверка и загрузка заказа покупателя для чата поддержки.
// Заказы живут в отдельном сервисе orders: читаем через fetchAccountOrders,
// который уже фильтрует заказы по userId. В DTO отдаём только состав
// { name, quantity } — без адреса, телефона и email.

import {
  fetchAccountOrders,
  OrdersUnavailableError,
  type ServiceOrder,
} from "../orders-client";

export interface SupportOrderSummary {
  id: string;
  number: string;
  status: string;
  total: number;
  createdAt: string;
  items: { name: string; quantity: number }[];
}

export type VerifySupportOrderResult =
  | { state: "ok"; order: { id: string; number: string } }
  | { state: "invalid" }
  | { state: "unavailable" };

export type LoadSupportOrderResult =
  | { state: "ok"; order: SupportOrderSummary }
  | { state: "not_found" }
  | { state: "unavailable" };

type FoundOrder =
  | { state: "ok"; order: ServiceOrder }
  | { state: "not_found" }
  | { state: "unavailable" };

async function findOrder(userId: string, orderId: string): Promise<FoundOrder> {
  try {
    const { orders } = await fetchAccountOrders(userId);
    const order = orders.find((item) => item.id === orderId);
    return order ? { state: "ok", order } : { state: "not_found" };
  } catch (error) {
    if (error instanceof OrdersUnavailableError) return { state: "unavailable" };
    throw error;
  }
}

/** Подтвердить, что заказ принадлежит покупателю (для привязки к диалогу). */
export async function verifySupportOrder(
  userId: string,
  orderId: string,
): Promise<VerifySupportOrderResult> {
  const found = await findOrder(userId, orderId);
  if (found.state === "not_found") return { state: "invalid" };
  if (found.state === "unavailable") return { state: "unavailable" };
  return { state: "ok", order: { id: found.order.id, number: found.order.number } };
}

/** Загрузить заказ для показа в админке (только безопасные поля). */
export async function loadSupportOrder(
  userId: string,
  orderId: string,
): Promise<LoadSupportOrderResult> {
  const found = await findOrder(userId, orderId);
  if (found.state !== "ok") return found;
  const { order } = found;
  return {
    state: "ok",
    order: {
      id: order.id,
      number: order.number,
      status: order.status,
      total: order.total,
      createdAt: order.createdAt,
      items: order.items.map(({ name, quantity }) => ({ name, quantity })),
    },
  };
}
