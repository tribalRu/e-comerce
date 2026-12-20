// Формы данных и подписи админки заказов: список, карточка заказа и аналитика
// используют одни и те же типы ответов API и словари меток.

import { ORDER_STATUSES, ORDER_STATUS_LABELS } from "@/lib/order-status";

export interface AdminOrderItem {
  id: string;
  productId: number;
  name: string;
  nameOriginal: string;
  sourceCodes: string;
  price: number;
  quantity: number;
  shipperFee: number;
  image: string;
}

export interface AdminOrderPayment {
  id: string;
  sequence: number;
  amount: number;
  kind: string;
  comment: string;
  createdAt: string;
}

export interface AdminOrder {
  id: string;
  userId: string | null;
  number: string;
  status: string;
  total: number;
  prepaymentExpected: number;
  paidAmount: number;
  // Стоимость доставки и её оплата (отдельно от товаров), трек-номер ТК
  deliveryCost: number;
  deliveryPaidAmount: number;
  trackNumber: string;
  // Журнал оплат приходит только из карточки заказа, в списке его нет
  payments?: AdminOrderPayment[];
  delivery: string;
  carrier: string;
  payment: string;
  customerName: string;
  phone: string;
  email: string | null;
  address: string | null;
  addressRegion: string;
  addressCity: string;
  addressStreet: string;
  addressLine2: string;
  postalCode: string;
  // ПВЗ/отделение выбранной ТК (id из виджета), null - не выбран
  pointId: string | null;
  comment: string | null;
  createdAt: string;
  items: AdminOrderItem[];
}

// Варианты статуса для select'ов: [значение, метка]
export const STATUS_OPTIONS = ORDER_STATUSES.map(
  (status) => [status, ORDER_STATUS_LABELS[status]] as const,
);

export const STATUS_COLORS: Record<string, string> = {
  new: "#CC0000",
  prepayment: "#b45309",
  paid: "#0f7b3f",
  ordered: "#7c3aed",
  ready: "#b45309",
  shipped: "#1d4ed8",
  delivered: "#0f7b3f",
  cancelled: "#6b7280",
};

// Короткие подписи шагов полосы статусов в карточке заказа
export const STATUS_STEP_LABELS: Record<string, string> = {
  new: "Новый",
  prepayment: "Предоплата",
  paid: "Оплачен",
  ordered: "Заказано у поставщика",
  ready: "На складе",
  shipped: "Отправлено ТК",
  delivered: "Получено",
  cancelled: "Отменён",
};

// Бейдж статуса в карточке заказа: цвет фона и текста по статусу
export const STATUS_BADGE_STYLES: Record<string, { background: string; color: string }> = {
  new: { background: "#E8EFFD", color: "#1d4ed8" },
  prepayment: { background: "#FDF1E2", color: "#b45309" },
  paid: { background: "#E7F6EC", color: "#0f7b3f" },
  shipped: { background: "#E8EFFD", color: "#1d4ed8" },
  ready: { background: "#FDF1E2", color: "#b45309" },
  delivered: { background: "#E7F6EC", color: "#0f7b3f" },
  cancelled: { background: "#ECECEC", color: "#6b7280" },
};

// Тип записи журнала оплат - плашка в карточке платежа
export const PAYMENT_KIND_LABELS: Record<string, string> = {
  prepayment: "Предоплата",
  final: "Доплата",
  manual: "Платёж",
};

export type DeliveryStatus = "none" | "pending" | "paid";

// Статус оплаты доставки: не рассчитана → ожидает оплаты → оплачена
export function deliveryStatus(order: {
  deliveryCost: number;
  deliveryPaidAmount: number;
}): DeliveryStatus {
  if (order.deliveryCost <= 0) return "none";
  return order.deliveryPaidAmount >= order.deliveryCost ? "paid" : "pending";
}

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  none: "Не рассчитана",
  pending: "Ожидает оплаты",
  paid: "Оплачена",
};

export const DELIVERY_LABELS: Record<string, string> = {
  pickup: "Самовывоз",
  courier: "Доставка",
};

export const CARRIER_LABELS: Record<string, string> = {
  post: "Почта России",
  yandex: "Яндекс Доставка",
  ozon: "OZON Доставка",
};

// Один select фильтра: значение кодирует и способ доставки, и ТК
export const DELIVERY_FILTERS = [
  ["all", "Все доставки"],
  ["pickup", "Самовывоз"],
  ["courier", "Доставка (любая ТК)"],
  ["post", "Почта России"],
  ["yandex", "Яндекс Доставка"],
  ["ozon", "OZON Доставка"],
] as const;

export const PAYMENT_LABELS: Record<string, string> = {
  card: "Картой",
  cash: "При получении",
};

// Способ доставки: для ТК - название компании, а не общее «Доставка»
export function deliveryLabel(order: { delivery: string; carrier: string }): string {
  if (order.delivery === "pickup") return DELIVERY_LABELS.pickup;
  return CARRIER_LABELS[order.carrier] ?? DELIVERY_LABELS.courier;
}

export function statusLabel(value: string): string {
  return ORDER_STATUS_LABELS[value as keyof typeof ORDER_STATUS_LABELS] ?? value;
}
