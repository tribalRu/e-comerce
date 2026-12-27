// Подписи и цвета статусов для админки закупок.

export const ORDER_STATUSES = [
  "draft",
  "ordered",
  "paid",
  "shipped_to_forwarder",
  "at_forwarder",
  "shipped_to_store",
  "received",
  "cancelled",
] as const;

export const ORDER_STATUS_LABELS: Record<string, string> = {
  draft: "Черновик",
  ordered: "Заказан",
  paid: "Оплачен",
  shipped_to_forwarder: "Отправлен форвардеру",
  at_forwarder: "У форвардера",
  shipped_to_store: "Отправлен в магазин",
  received: "Получен",
  cancelled: "Отменён",
};

export const ORDER_STATUS_COLORS: Record<string, string> = {
  draft: "#666666",
  ordered: "#1d4ed8",
  paid: "#0f7b3f",
  shipped_to_forwarder: "#b45309",
  at_forwarder: "#b45309",
  shipped_to_store: "#b45309",
  received: "#0f7b3f",
  cancelled: "#A80000",
};

export const SHIPMENT_TYPES = ["supplier", "forwarder"] as const;

export const SHIPMENT_TYPE_LABELS: Record<string, string> = {
  supplier: "Поставщик → Форвардер",
  forwarder: "Форвардер → Магазин",
};

export const SHIPMENT_STATUSES = [
  "pending",
  "in_transit",
  "customs",
  "delivered",
  "delayed",
  "lost",
] as const;

export const SHIPMENT_STATUS_LABELS: Record<string, string> = {
  pending: "Ожидает отправки",
  in_transit: "В пути",
  customs: "На таможне",
  delivered: "Доставлено",
  delayed: "Задержано",
  lost: "Потеряно",
};

export const SHIPMENT_STATUS_COLORS: Record<string, string> = {
  pending: "#666666",
  in_transit: "#1d4ed8",
  customs: "#b45309",
  delivered: "#0f7b3f",
  delayed: "#b45309",
  lost: "#A80000",
};

export const EXCHANGE_RATE_SOURCES = ["unired", "freedom", "manual", "crypto"] as const;

export const EXCHANGE_RATE_SOURCE_LABELS: Record<string, string> = {
  unired: "Unired",
  freedom: "Freedom Finance",
  manual: "Вручную",
  crypto: "Криптокошелёк",
};

export const PAYMENT_METHODS = ["card", "paypal", "crypto"] as const;

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  card: "Карта",
  paypal: "PayPal",
  crypto: "Крипта",
};

export const WAREHOUSE_KIND_LABELS: Record<string, string> = {
  store: "Склад магазина",
  forwarder: "Склад форвардера",
};

export const SUPPLIER_STATUS_LABELS: Record<string, string> = {
  active: "Активен",
  suspended: "Приостановлен",
};

export const WAREHOUSE_STATUS_LABELS: Record<string, string> = {
  active: "Активен",
  inactive: "Отключён",
};

export const STOCK_KIND_LABELS: Record<string, string> = {
  receive: "Приход",
  sell: "Продажа",
  adjust: "Правка",
  transfer: "Перемещение",
  reserve: "Резерв",
  release: "Снятие резерва",
};
