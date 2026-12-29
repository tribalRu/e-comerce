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
  ordered: "Заказано",
  paid: "Оплачено",
  shipped_to_forwarder: "Отправлено",
  at_forwarder: "У форвардера",
  shipped_to_store: "Отправлен в магазин",
  received: "Доставлено",
  cancelled: "Отменён",
};

// Статусы, доступные при создании заказа поставщику.
export const ORDER_CREATE_STATUSES = [
  "ordered",
  "paid",
  "shipped_to_forwarder",
  "received",
] as const;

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

export const ORDER_STATUS_CLASSES: Record<string, string> = {
  draft: "bg-gray-100 text-gray-600",
  ordered: "bg-sky-50 text-sky-700",
  paid: "bg-emerald-50 text-emerald-700",
  shipped_to_forwarder: "bg-amber-50 text-amber-700",
  at_forwarder: "bg-amber-50 text-amber-700",
  shipped_to_store: "bg-amber-50 text-amber-700",
  received: "bg-emerald-50 text-emerald-700",
  cancelled: "bg-[#FCE8E8] text-[#CC0000]",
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

export const SHIPMENT_STATUS_CLASSES: Record<string, string> = {
  pending: "bg-gray-100 text-gray-600",
  in_transit: "bg-sky-50 text-sky-700",
  customs: "bg-amber-50 text-amber-700",
  delivered: "bg-emerald-50 text-emerald-700",
  delayed: "bg-amber-50 text-amber-700",
  lost: "bg-[#FCE8E8] text-[#CC0000]",
};

export const SUPPLIER_STATUS_CLASSES: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700",
  suspended: "bg-amber-50 text-amber-700",
  inactive: "bg-gray-100 text-gray-600",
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

export const PAYMENT_ACCOUNT_TYPES = [
  "visa",
  "mastercard",
  "unionpay",
  "paypal",
  "crypto",
] as const;
export type PaymentAccountType = (typeof PAYMENT_ACCOUNT_TYPES)[number];

export const PAYMENT_ACCOUNT_TYPE_LABELS: Record<PaymentAccountType, string> = {
  visa: "Visa",
  mastercard: "MasterCard",
  unionpay: "UnionPay",
  paypal: "PayPal",
  crypto: "Crypto",
};

export const PAYMENT_ACCOUNT_TYPE_CURRENCIES: Record<
  PaymentAccountType,
  readonly string[]
> = {
  visa: ["USD", "EUR", "RUB"],
  mastercard: ["USD", "EUR", "RUB"],
  unionpay: ["CNY", "RUB"],
  paypal: ["USD", "RUB"],
  crypto: ["USDT"],
};

export const PAYMENT_CURRENCY_OPTIONS = [
  { code: "USD", symbol: "$", label: "Доллар" },
  { code: "EUR", symbol: "€", label: "Евро" },
  { code: "RUB", symbol: "₽", label: "Рубли" },
  { code: "CNY", symbol: "¥", label: "Юани" },
  { code: "USDT", symbol: "₮", label: "" },
] as const;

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
