// Типы ответов админского API сервиса закупок (даты приходят строками ISO).

export interface AddressView {
  id: string;
  country: string;
  label: string;
  address: string;
  recipient: string;
  phone: string;
  isDefault: boolean;
  // Структурированный адрес форвардера (у адресов поставщика не заполняется)
  firstName?: string;
  lastName?: string;
  city?: string;
  line1?: string;
  line2?: string;
  zip?: string;
  state?: string;
  workDays?: string;
  workTimeFrom?: string;
  workTimeTo?: string;
}

export interface SupplierView {
  id: string;
  name: string;
  country: string;
  status: string;
  comment: string;
  defaultForwarderId: string | null;
  defaultForwarderAddressId: string | null;
  defaultForwarder: {
    id: string;
    name: string;
    country: string;
    addresses?: AddressView[];
  } | null;
  addresses: AddressView[];
  _count: { orders: number };
}

export interface ForwarderView {
  id: string;
  name: string;
  country: string;
  status: string;
  comment: string;
  addresses: AddressView[];
  _count: { shipments: number; defaultForSuppliers: number };
}

export interface WarehouseView {
  id: string;
  name: string;
  kind: string;
  country: string;
  address: string;
  status: string;
  _count: { stock: number };
}

export interface PaymentAccountTransactionView {
  id: string;
  accountId: string;
  type: string;
  amount: number;
  currency: string;
  rate: number | null;
  isSubsequent: boolean;
  occurredAt: string;
  createdAt: string;
}

export interface PaymentAccountBalance {
  currency: string;
  amount: number;
}

export interface PaymentAccountView {
  id: string;
  name: string;
  kind: string;
  cardNetwork: string;
  accountId: string;
  currency: string;
  currencies: string;
  isEnabled: boolean;
  comment: string;
  cardImage: string;
  linkedAccountId?: string | null;
  transactions?: PaymentAccountTransactionView[];
  payments?: PaymentView[];
  balances?: PaymentAccountBalance[];
}

export interface ExchangeRateView {
  id: string;
  source: string;
  rate: number;
  date: string;
  amountRUB: number | null;
  isSubsequent: boolean;
  comment: string;
  createdAt: string;
}

export interface StockView {
  id: string;
  productId: number;
  warehouseId: string;
  quantity: number;
  reserved: number;
  available: number;
  warehouse: { id: string; name: string; kind: string; status: string };
}

export interface StockSummary {
  productId: number;
  tracked: boolean;
  available: number;
  stocks: StockView[];
}

export interface StockTransactionView {
  id: string;
  productId: number;
  warehouseId: string;
  delta: number;
  kind: string;
  purchaseOrderId: string | null;
  note: string;
  createdAt: string;
}

export interface PurchaseOrderItemView {
  id: string;
  productId: number;
  name: string;
  sourceCodes: string;
  quantity: number;
  unitUSD: number;
  unitRUB: number;
  totalUSD: number;
  totalRUB: number;
  receivedQuantity: number;
  comment: string;
}

export interface PaymentView {
  id: string;
  purchaseOrderId: string;
  amountUSD: number;
  exchangeRate: number | null;
  exchangeRateSource: string | null;
  amountRUB: number;
  paymentMethod: string;
  accountName: string;
  accountId: string;
  paymentAccountId?: string | null;
  paymentAccount?: { id: string; name: string; kind: string } | null;
  transactionId: string;
  paidAt: string;
  comment: string;
  createdAt: string;
  purchaseOrder?: {
    id: string;
    number: string;
    currency?: string | null;
    supplier?: { id: string; name: string } | null;
  } | null;
}

export interface ShipmentView {
  id: string;
  type: string;
  trackNumber: string;
  carrier: string;
  status: string;
  sentAt: string | null;
  expectedAt: string | null;
  receivedAt: string | null;
  deliveryDays: number;
  notes: string;
  purchaseOrderId: string | null;
  supplierId: string | null;
  forwarderId: string | null;
  fromWarehouseId: string | null;
  toWarehouseId: string | null;
  purchaseOrder?: { id: string; number: string; status: string } | null;
  supplier?: { id: string; name: string } | null;
  forwarder?: { id: string; name: string } | null;
  fromWarehouse?: { id: string; name: string } | null;
  toWarehouse?: { id: string; name: string } | null;
  createdAt: string;
}

export interface DeliveryEventView {
  id: string;
  purchaseOrderId: string;
  source: string;
  status: string;
  description: string;
  trackingNumber: string;
  carrier: string;
  occurredAt: string;
  createdAt: string;
}

export interface PurchaseOrderView {
  id: string;
  number: string;
  supplierId: string;
  supplierAddressId: string | null;
  warehouseId: string | null;
  userId: string | null;
  orderNumber: string | null;
  orderItemId: string | null;
  supplierOrderNumber: string | null;
  status: string;
  currency: string;
  subtotalUSD: number;
  shippingUSD: number;
  totalUSD: number;
  paidUSD: number;
  exchangeRate: number | null;
  exchangeRateSource: string | null;
  orderedAt: string | null;
  paidAt: string | null;
  shippedAt: string | null;
  expectedAt: string | null;
  receivedAt: string | null;
  comment: string;
  createdAt: string;
  updatedAt: string;
  supplier: { id: string; name: string; country: string; status: string };
  supplierAddress: AddressView | null;
  warehouse: { id: string; name: string; kind: string } | null;
  items: PurchaseOrderItemView[];
  payments: PaymentView[];
  deliveryEvents: DeliveryEventView[];
  shipments: ShipmentView[];
}
