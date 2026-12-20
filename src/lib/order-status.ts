// Статусы заказа: единый список для админки, ЛК и Telegram-уведомлений.
// В БД это свободная строка (`Order.status`), поэтому неизвестные старые
// значения не ломают UI — orderStatusLabel возвращает их как есть.

// Порядок - жизненный цикл заказа: он же порядок шагов в админке orders
export const ORDER_STATUSES = [
  "new",
  "prepayment",
  "paid",
  "ordered",
  "ready",
  "shipped",
  "delivered",
  "cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: "Заказ оформлен",
  prepayment: "Предоплата",
  paid: "Оплачен",
  ordered: "Заказано у поставщика",
  ready: "Готов к выдаче",
  shipped: "Отправлен",
  delivered: "Доставлен",
  cancelled: "Отменён",
};

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && (ORDER_STATUSES as readonly string[]).includes(value);
}

/** Метка статуса; неизвестные значения (старые данные) показываем как есть. */
export function orderStatusLabel(value: string): string {
  return isOrderStatus(value) ? ORDER_STATUS_LABELS[value] : value;
}
