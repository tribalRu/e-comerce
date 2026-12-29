// Zod-схемы входных данных API сервиса закупок.
// Поля повторяют актуальную Prisma-схему (PurchaseOrder + items, Payment,
// Shipment, ExchangeRate, PaymentAccount), а не устаревшие плоские формы
// из первого черновика валидации.

import { z } from "zod";

const idSchema = z.string().trim().min(1, "Не указан идентификатор").max(64, "Слишком длинный идентификатор");
const positiveInt = z.number().int().positive();
const nonNegativeInt = z.number().int().min(0);
const boundedInt = z.number().int().min(0).max(2_000_000_000);

export const PURCHASE_ORDER_STATUSES = [
  "draft",
  "ordered",
  "paid",
  "shipped_to_forwarder",
  "at_forwarder",
  "shipped_to_store",
  "received",
  "cancelled",
] as const;
export const purchaseOrderStatusSchema = z.enum(PURCHASE_ORDER_STATUSES);
export type PurchaseOrderStatus = z.infer<typeof purchaseOrderStatusSchema>;

export const SHIPMENT_TYPES = ["supplier", "forwarder"] as const;
export const shipmentTypeSchema = z.enum(SHIPMENT_TYPES);
export type ShipmentType = z.infer<typeof shipmentTypeSchema>;

export const SHIPMENT_STATUSES = [
  "pending",
  "in_transit",
  "customs",
  "delivered",
  "delayed",
  "lost",
] as const;
export const shipmentStatusSchema = z.enum(SHIPMENT_STATUSES);
export type ShipmentStatus = z.infer<typeof shipmentStatusSchema>;

export const EXCHANGE_RATE_SOURCES = ["unired", "freedom", "manual", "crypto"] as const;
export const exchangeRateSourceSchema = z.enum(EXCHANGE_RATE_SOURCES);
export type ExchangeRateSource = z.infer<typeof exchangeRateSourceSchema>;

export const PAYMENT_METHODS = ["card", "paypal", "crypto"] as const;
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const CARD_NETWORKS = ["visa", "mastercard", "unionpay"] as const;
export type CardNetwork = (typeof CARD_NETWORKS)[number];

const cardNetworkSchema = z
  .string()
  .trim()
  .transform((value) => value.toLowerCase())
  .refine(
    (value) => value === "" || (CARD_NETWORKS as readonly string[]).includes(value),
    { message: "Платёжная система — Visa, MasterCard или UnionPay" },
  );

const paymentCurrencySchema = z
  .string()
  .trim()
  .regex(/^(?:[A-Za-z]{3}|USDT)$/i, "Валюта — код из 3 букв или USDT")
  .transform((value) => value.toUpperCase());

const paymentCurrenciesSchema = z
  .array(paymentCurrencySchema)
  .min(1, "Выберите хотя бы одну валюту")
  .max(10);

export const WAREHOUSE_KINDS = ["store", "forwarder"] as const;
export const warehouseKindSchema = z.enum(WAREHOUSE_KINDS);

/* ---------- Адреса поставщиков и форвардеров ---------- */

const addressSchema = z.object({
  country: z.string().trim().min(2, "Укажите страну").max(100),
  label: z.string().trim().max(100).optional().default(""),
  address: z.string().trim().min(1, "Укажите адрес").max(500),
  recipient: z.string().trim().max(200).optional().default(""),
  phone: z.string().trim().max(100).optional().default(""),
  isDefault: z.boolean().optional().default(false),
});

/* ---------- Поставщик ---------- */

export const createSupplierSchema = z.object({
  name: z.string().trim().min(1, "Укажите название поставщика").max(200),
  country: z.string().trim().min(2, "Укажите страну").max(100),
  status: z.enum(["active", "suspended"]).default("active"),
  comment: z.string().trim().max(1000).optional().default(""),
  defaultForwarderId: z.string().trim().min(1).max(64).nullable().optional(),
  defaultForwarderAddressId: z.string().trim().min(1).max(64).nullable().optional(),
  addresses: z.array(addressSchema).max(50).optional(),
});

export const updateSupplierSchema = z.object({
  name: z.string().trim().min(1, "Укажите название поставщика").max(200).optional(),
  country: z.string().trim().min(2, "Укажите страну").max(100).optional(),
  status: z.enum(["active", "suspended"]).optional(),
  comment: z.string().trim().max(1000).optional(),
  defaultForwarderId: z.string().trim().min(1).max(64).nullable().optional(),
  defaultForwarderAddressId: z.string().trim().min(1).max(64).nullable().optional(),
  addresses: z.array(addressSchema).max(50).optional(),
});
export type SupplierInput = z.infer<typeof createSupplierSchema>;
export type SupplierUpdateInput = z.infer<typeof updateSupplierSchema>;
export type AddressInput = z.infer<typeof addressSchema>;

/* ---------- Форвардер ---------- */

// Адрес приёма заказа форвардера: поля как в карточке «Ваш адрес»
// (First name / Last name / City / Address Line 1 / Address Line 2 / ZIP / State / Phone).
// Старые плоские поля address/recipient оставлены для совместимости API.
const forwarderAddressSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  country: z.string().trim().max(100).optional().default(""),
  label: z.string().trim().max(100).optional().default(""),
  firstName: z.string().trim().max(100).optional().default(""),
  lastName: z.string().trim().max(100).optional().default(""),
  city: z.string().trim().max(100).optional().default(""),
  line1: z.string().trim().max(300).optional().default(""),
  line2: z.string().trim().max(300).optional().default(""),
  zip: z.string().trim().max(20).optional().default(""),
  state: z.string().trim().max(100).optional().default(""),
  workDays: z.string().trim().max(100).optional().default(""),
  workTimeFrom: z.string().trim().max(10).optional().default(""),
  workTimeTo: z.string().trim().max(10).optional().default(""),
  phone: z.string().trim().max(100).optional().default(""),
  address: z.string().trim().max(500).optional().default(""),
  recipient: z.string().trim().max(200).optional().default(""),
  isDefault: z.boolean().optional().default(false),
});
export type ForwarderAddressInput = z.input<typeof forwarderAddressSchema>;

export const createForwarderSchema = z.object({
  name: z.string().trim().min(1, "Укажите название форвардера").max(200),
  country: z.string().trim().min(2, "Укажите страну").max(100),
  status: z.enum(["active", "suspended"]).default("active"),
  comment: z.string().trim().max(1000).optional().default(""),
  addresses: z.array(forwarderAddressSchema).max(50).optional(),
});

export const updateForwarderSchema = z.object({
  name: z.string().trim().min(1, "Укажите название форвардера").max(200).optional(),
  country: z.string().trim().min(2, "Укажите страну").max(100).optional(),
  status: z.enum(["active", "suspended"]).optional(),
  comment: z.string().trim().max(1000).optional(),
  addresses: z.array(forwarderAddressSchema).max(50).optional(),
});
export type UpdateForwarderInput = z.input<typeof updateForwarderSchema>;

/* ---------- Склад ---------- */

export const createWarehouseSchema = z.object({
  name: z.string().trim().min(1, "Укажите название склада").max(200),
  kind: warehouseKindSchema,
  country: z.string().trim().max(100).optional().default(""),
  address: z.string().trim().max(500).optional().default(""),
  status: z.enum(["active", "inactive"]).default("active"),
});

export const updateWarehouseSchema = z.object({
  name: z.string().trim().min(1, "Укажите название склада").max(200).optional(),
  kind: warehouseKindSchema.optional(),
  country: z.string().trim().max(100).optional(),
  address: z.string().trim().max(500).optional(),
  status: z.enum(["active", "inactive"]).optional(),
});
export type CreateWarehouseInput = z.infer<typeof createWarehouseSchema>;
export type UpdateWarehouseInput = z.infer<typeof updateWarehouseSchema>;

/* ---------- Остатки ---------- */

export const configureStockSchema = z.object({
  productId: positiveInt,
  warehouseId: idSchema,
  quantity: nonNegativeInt,
  reserved: nonNegativeInt.optional(),
  note: z.string().trim().max(500).optional().default(""),
});

export const transferStockSchema = z
  .object({
    productId: positiveInt,
    fromWarehouseId: idSchema,
    toWarehouseId: idSchema,
    quantity: positiveInt,
    note: z.string().trim().max(500).optional().default(""),
  })
  .refine((value) => value.fromWarehouseId !== value.toWarehouseId, {
    message: "Склады-отправитель и получатель должны различаться",
    path: ["toWarehouseId"],
  });

/* ---------- Заказ поставщику ---------- */

const purchaseOrderItemSchema = z.object({
  id: idSchema.optional(),
  productId: positiveInt,
  name: z.string().trim().min(1, "Укажите название товара").max(300),
  sourceCodes: z.string().trim().max(1000).optional().default(""),
  quantity: positiveInt,
  unitUSD: boundedInt,
  comment: z.string().trim().max(500).optional().default(""),
});

export const createPurchaseOrderSchema = z.object({
  supplierId: idSchema,
  supplierAddressId: idSchema.optional(),
  forwarderAddressId: idSchema.optional(),
  warehouseId: idSchema.optional(),
  userId: z.string().trim().max(64).optional(),
  orderNumber: z.string().trim().max(64).optional(),
  orderItemId: z.string().trim().max(64).optional(),
  supplierOrderNumber: z.string().trim().max(100).optional(),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, "Валюта — три латинские буквы")
    .transform((value) => value.toUpperCase())
    .optional()
    .default("USD"),
  shippingUSD: boundedInt.optional().default(0),
  exchangeRate: z.number().finite().positive().max(1_000_000).optional(),
  exchangeRateSource: exchangeRateSourceSchema.optional(),
  status: purchaseOrderStatusSchema.optional(),
  orderedAt: z.coerce.date().optional(),
  paidAt: z.coerce.date().optional(),
  expectedAt: z.coerce.date().optional(),
  comment: z.string().trim().max(1000).optional().default(""),
  idempotencyKey: z.string().trim().min(8).max(100).optional(),
  items: z
    .array(purchaseOrderItemSchema)
    .min(1, "Добавьте хотя бы одну позицию")
    .max(100, "Слишком много позиций"),
});
export type CreatePurchaseOrderInput = z.infer<typeof createPurchaseOrderSchema>;

export const updatePurchaseOrderSchema = z.object({
  supplierId: idSchema.optional(),
  supplierAddressId: idSchema.nullable().optional(),
  forwarderAddressId: idSchema.nullable().optional(),
  warehouseId: idSchema.nullable().optional(),
  supplierOrderNumber: z.string().trim().max(100).nullable().optional(),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, "Валюта — три латинские буквы")
    .transform((value) => value.toUpperCase())
    .optional(),
  shippingUSD: boundedInt.optional(),
  exchangeRate: z.number().finite().positive().max(1_000_000).nullable().optional(),
  exchangeRateSource: exchangeRateSourceSchema.optional(),
  status: purchaseOrderStatusSchema.optional(),
  paidAt: z.coerce.date().nullable().optional(),
  expectedAt: z.coerce.date().nullable().optional(),
  comment: z.string().trim().max(1000).optional(),
  items: z
    .array(purchaseOrderItemSchema)
    .min(1, "Добавьте хотя бы одну позицию")
    .max(100, "Слишком много позиций")
    .optional(),
});
export type UpdatePurchaseOrderInput = z.infer<typeof updatePurchaseOrderSchema>;

export const updatePurchaseOrderStatusSchema = z.object({
  status: purchaseOrderStatusSchema,
  orderedAt: z.coerce.date().optional(),
  paidAt: z.coerce.date().optional(),
  expectedAt: z.coerce.date().optional(),
  receivedAt: z.coerce.date().optional(),
  exchangeRate: z.number().finite().positive().max(1_000_000).optional(),
  exchangeRateSource: exchangeRateSourceSchema.optional(),
  comment: z.string().trim().max(1000).optional(),
});

export const recordPaymentSchema = z.object({
  amountUSD: positiveInt,
  paymentMethod: paymentMethodSchema,
  accountName: z.string().trim().max(200).optional().default(""),
  accountId: z.string().trim().max(300).optional().default(""),
  paymentAccountId: idSchema.nullable().optional(),
  transactionId: z.string().trim().max(200).optional().default(""),
  exchangeRate: z.number().finite().positive().max(1_000_000).optional(),
  exchangeRateSource: exchangeRateSourceSchema.optional(),
  paidAt: z.coerce.date().optional(),
  comment: z.string().trim().max(1000).optional().default(""),
});
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

export const receiveOrderSchema = z.object({
  warehouseId: idSchema.optional(),
  receivedAt: z.coerce.date().optional(),
  note: z.string().trim().max(500).optional().default(""),
  items: z
    .array(
      z.object({
        itemId: idSchema,
        receivedQuantity: nonNegativeInt,
      }),
    )
    .max(100)
    .optional(),
});

/* ---------- Отслеживание (shipments) ---------- */

export const createShipmentSchema = z.object({
  type: shipmentTypeSchema,
  trackNumber: z.string().trim().max(200).optional().default(""),
  carrier: z.string().trim().max(200).optional().default(""),
  status: shipmentStatusSchema.optional().default("pending"),
  sentAt: z.coerce.date().optional(),
  expectedAt: z.coerce.date().optional(),
  receivedAt: z.coerce.date().optional(),
  deliveryDays: nonNegativeInt.optional(),
  notes: z.string().trim().max(2000).optional().default(""),
  purchaseOrderId: idSchema.optional(),
  supplierId: idSchema.optional(),
  forwarderId: idSchema.optional(),
  fromWarehouseId: idSchema.optional(),
  toWarehouseId: idSchema.optional(),
});

export const updateShipmentSchema = z.object({
  type: shipmentTypeSchema.optional(),
  trackNumber: z.string().trim().max(200).optional(),
  carrier: z.string().trim().max(200).optional(),
  status: shipmentStatusSchema.optional(),
  sentAt: z.coerce.date().nullable().optional(),
  expectedAt: z.coerce.date().nullable().optional(),
  receivedAt: z.coerce.date().nullable().optional(),
  deliveryDays: nonNegativeInt.optional(),
  notes: z.string().trim().max(2000).optional(),
  purchaseOrderId: idSchema.nullable().optional(),
  supplierId: idSchema.nullable().optional(),
  forwarderId: idSchema.nullable().optional(),
  fromWarehouseId: idSchema.nullable().optional(),
  toWarehouseId: idSchema.nullable().optional(),
});
export type UpdateShipmentInput = z.infer<typeof updateShipmentSchema>;

export const trackOrderSchema = updateShipmentSchema.extend({
  shipmentId: idSchema.optional(),
  type: shipmentTypeSchema.optional(),
});

/* ---------- Курсы валют ---------- */

export const createExchangeRateSchema = z
  .object({
    source: exchangeRateSourceSchema,
    rate: z.number().finite().positive().max(1_000_000),
    date: z.coerce.date(),
    amountRUB: z.number().int().positive().max(2_000_000_000).optional(),
    comment: z.string().trim().max(500).optional().default(""),
  })
  .superRefine((value, ctx) => {
    if (value.source === "freedom" && value.amountRUB === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "Для курса Freedom Finance укажите сумму пополнения",
        path: ["amountRUB"],
      });
    }
  });

/* ---------- Платёжные инструменты ---------- */

export const createPaymentAccountSchema = z.object({
  name: z.string().trim().min(1, "Укажите название инструмента").max(200),
  kind: paymentMethodSchema,
  cardNetwork: cardNetworkSchema.optional().default(""),
  accountId: z.string().trim().max(300).optional().default(""),
  currency: paymentCurrencySchema.optional(),
  currencies: paymentCurrenciesSchema.optional(),
  linkedAccountId: idSchema.nullable().optional(),
  isEnabled: z.boolean().optional().default(true),
  comment: z.string().trim().max(1000).optional().default(""),
});

export const PAYMENT_ACCOUNT_TRANSACTION_TYPES = ["topup", "adjustment"] as const;
export type PaymentAccountTransactionType =
  (typeof PAYMENT_ACCOUNT_TRANSACTION_TYPES)[number];

export const createPaymentAccountTransactionSchema = z
  .object({
    type: z.enum(PAYMENT_ACCOUNT_TRANSACTION_TYPES),
    amount: z.number().finite().min(-100_000_000).max(100_000_000),
    currency: paymentCurrencySchema,
    rate: z.number().finite().positive().max(1_000_000).nullable().optional(),
    occurredAt: z.coerce.date().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.type === "topup") {
      if (value.amount <= 0) {
        ctx.addIssue({
          code: "custom",
          message: "Сумма пополнения должна быть больше нуля",
          path: ["amount"],
        });
      }
      if (value.currency !== "RUB" && (value.rate === undefined || value.rate === null)) {
        ctx.addIssue({
          code: "custom",
          message: "Для пополнения в валюте укажите курс",
          path: ["rate"],
        });
      }
    } else if (value.amount === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Сумма корректировки не может быть нулевой",
        path: ["amount"],
      });
    }
  });

export const reorderPaymentAccountsSchema = z.object({
  ids: z
    .array(idSchema)
    .min(1, "Не передан порядок инструментов")
    .max(500, "Слишком много инструментов"),
});

export const updatePaymentAccountSchema = z.object({
  name: z.string().trim().min(1, "Укажите название инструмента").max(200).optional(),
  kind: paymentMethodSchema.optional(),
  cardNetwork: cardNetworkSchema.optional(),
  accountId: z.string().trim().max(300).optional(),
  currency: paymentCurrencySchema.optional(),
  currencies: paymentCurrenciesSchema.optional(),
  linkedAccountId: idSchema.nullable().optional(),
  isEnabled: z.boolean().optional(),
  comment: z.string().trim().max(1000).optional(),
});
