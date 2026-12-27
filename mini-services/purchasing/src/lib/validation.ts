import { z } from "zod";

const idSchema = z.string().uuid();

/* ---------- Заказ поставщику ---------- */
export const createOrderSchema = z.object({
  supplierId: idSchema,
  supplierAddressId: idSchema.optional(),
  warehouseId: idSchema.optional(),
  deliveryMethod: z.enum(["SUPPLIER", "FORWARDER", "OWN"]),
  productId: z.number().int().positive(),
  name: z.string().min(1).max(300),
  sourceCodes: z.string().max(1000).optional(),
  quantity: z.number().int().positive(),
  unitUSD: z.number().int().nonnegative(),
  exchangeRate: z.number().positive(),
  exchangeRateSource: z.enum(["unired", "freedom", "manual", "crypto"]),
  paymentMethod: z.enum(["CARD", "PAYPAL", "CRYPTO"]),
  cryptoWallet: z.string().optional(),
  idempotencyKey: z.string().optional(),
  comment: z.string().max(1000).optional(),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum([
    "draft",
    "ordered",
    "paid",
    "shipped_to_forwarder",
    "at_forwarder",
    "shipped_to_store",
    "received",
    "cancelled",
  ]),
  paymentMethod: z.enum(["card", "paypal", "crypto"]).optional(),
  cryptoWallet: z.string().optional(),
  exchangeRate: z.number().positive().optional(),
  exchangeRateSource: z.enum(["unired", "freedom", "manual", "crypto"]).optional(),
});

/* ---------- Поставщик ---------- */
export const createSupplierSchema = z.object({
  name: z.string().min(1).max(200),
  country: z.string().min(2).max(100),
  status: z.enum(["active", "suspended"]).default("active"),
  comment: z.string().max(1000).optional(),
  addresses: z
    .array(
      z.object({
        country: z.string().min(2).max(100),
        label: z.string().max(100).optional(),
        address: z.string().min(1).max(500),
        recipient: z.string().max(200).optional(),
        phone: z.string().max(100).optional(),
        isDefault: z.boolean().optional().default(false),
      }),
    )
    .optional(),
});

export const updateSupplierSchema = createSupplierSchema.partial();

/* ---------- Склад ---------- */
export const createWarehouseSchema = z.object({
  name: z.string().min(1).max(200),
  kind: z.enum(["store", "forwarder"]),
  country: z.string().min(2).max(100),
  address: z.string().min(1).max(500),
  status: z.enum(["active", "inactive"]).default("active"),
});

export const updateWarehouseSchema = createWarehouseSchema.partial();

/* ---------- Остаток ---------- */
export const configureStockSchema = z.object({
  productId: z.number().int().positive(),
  warehouseId: idSchema,
  quantity: z.number().int().nonnegative(),
  reserved: z.number().int().nonnegative().optional(),
});

/* ---------- Отправка ---------- */
export const createShipmentSchema = z.object({
  type: z.enum(["supplier", "forwarder"]),
  trackNumber: z.string().max(200).optional(),
  carrier: z.string().max(200).optional(),
  status: z
    .enum(["pending", "in_transit", "customs", "delivered", "delayed", "lost"])
    .default("pending"),
  sentAt: z.string().datetime().optional(),
  expectedAt: z.string().datetime().optional(),
  deliveryDays: z.number().int().nonnegative().optional(),
  notes: z.string().max(2000).optional(),
  purchaseOrderId: idSchema.optional(),
  supplierId: idSchema.optional(),
  forwarderId: idSchema.optional(),
  fromWarehouseId: idSchema.optional(),
  toWarehouseId: idSchema.optional(),
});

/* ---------- Платёжный инструмент ---------- */
export const createPaymentAccountSchema = z.object({
  name: z.string().min(1).max(200),
  kind: z.enum(["card", "paypal", "crypto"]),
  accountId: z.string().min(1).max(300),
  currency: z.string().min(3).max(3).default("USD"),
  isEnabled: z.boolean().default(true),
  comment: z.string().max(1000).optional(),
});
