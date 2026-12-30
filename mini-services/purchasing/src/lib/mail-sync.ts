// Синхронизация почты Gmail (IMAP): читаем письма Amazon/Walmart/Target,
// разбираем события доставки и привязываем их к заказам поставщику.

import { createHash } from "node:crypto";
import { ImapFlow } from "imapflow";
import { simpleParser, type ParsedMail } from "mailparser";
import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { parseRetailerMail, type ParsedRetailerMail } from "@/lib/mail-parsing";
import { computeDeliveryDays } from "@/lib/shipments";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_MESSAGES_PER_SYNC = 500;

export interface MailSyncResult {
  configured: boolean;
  fetched: number;
  applied: number;
  unmatched: number;
  ignored: number;
  skipped?: boolean;
  error?: string;
}

interface MailConfig {
  user: string;
  password: string;
  host: string;
  port: number;
  mailbox: string;
}

function mailConfig(): MailConfig | null {
  const user = (process.env.GMAIL_USER ?? "").trim();
  const password = (process.env.GMAIL_APP_PASSWORD ?? "").replace(/\s+/g, "");
  if (!user || !password) return null;
  const portNumber = Number(process.env.GMAIL_IMAP_PORT ?? "993");
  return {
    user,
    password,
    host: (process.env.GMAIL_IMAP_HOST ?? "imap.gmail.com").trim() || "imap.gmail.com",
    port: Number.isFinite(portNumber) && portNumber > 0 ? portNumber : 993,
    mailbox: (process.env.GMAIL_MAILBOX ?? "INBOX").trim() || "INBOX",
  };
}

export function isMailConfigured(): boolean {
  return mailConfig() !== null;
}

interface MatchedOrder {
  id: string;
  status: string;
  shippedAt: Date | null;
  receivedAt: Date | null;
  warehouseId: string | null;
}

function normalizeSupplierName(value: string): string {
  return value.toLowerCase().replace(/(.)\1+/g, "$1");
}

async function findOrderForMail(parsed: ParsedRetailerMail): Promise<MatchedOrder | null> {
  const select = {
    id: true,
    status: true,
    shippedAt: true,
    receivedAt: true,
    warehouseId: true,
  } as const;

  if (parsed.orderNumber) {
    const suppliers = await db.supplier.findMany({ select: { id: true, name: true } });
    const normalizedRetailer = normalizeSupplierName(parsed.retailer);
    const supplierIds = suppliers
      .filter((supplier) => normalizeSupplierName(supplier.name).includes(normalizedRetailer))
      .map((supplier) => supplier.id);
    if (supplierIds.length > 0) {
      const order = await db.purchaseOrder.findFirst({
        where: {
          supplierOrderNumber: parsed.orderNumber,
          supplierId: { in: supplierIds },
          status: { not: "cancelled" },
        },
        orderBy: { createdAt: "desc" },
        select,
      });
      if (order) return order;
    }
    // Опечатки в названии поставщика («Wallmart»): ищем по одному номеру заказа.
    const byNumber = await db.purchaseOrder.findFirst({
      where: {
        supplierOrderNumber: parsed.orderNumber,
        status: { not: "cancelled" },
      },
      orderBy: { createdAt: "desc" },
      select,
    });
    if (byNumber) return byNumber;
  }
  if (parsed.trackingNumber) {
    const shipment = await db.shipment.findFirst({
      where: { trackNumber: parsed.trackingNumber },
      orderBy: { createdAt: "desc" },
      select: { purchaseOrderId: true },
    });
    if (shipment?.purchaseOrderId) {
      return db.purchaseOrder.findUnique({
        where: { id: shipment.purchaseOrderId },
        select,
      });
    }
  }
  return null;
}

/**
 * Согласует даты заказа и отправок с накопленными событиями доставки:
 * самая ранняя не-delivered событие → shippedAt/sentAt,
 * последнее delivered → receivedAt и deliveryDays. События без трека
 * относятся к отправке заказа, события других треков не учитываются.
 */
async function reconcileOrderInTx(
  tx: Prisma.TransactionClient,
  orderId: string,
  orderDates: { shippedAt: Date | null; receivedAt: Date | null },
): Promise<void> {
  const events = await tx.orderDeliveryEvent.findMany({
    where: { purchaseOrderId: orderId },
    orderBy: { occurredAt: "asc" },
  });
  if (events.length === 0) return;

  const earliestShipped = events.find((event) => event.status !== "delivered") ?? null;
  const latestDelivered =
    [...events].reverse().find((event) => event.status === "delivered") ?? null;

  const orderData: Prisma.PurchaseOrderUncheckedUpdateInput = {};
  if (
    earliestShipped &&
    orderDates.shippedAt?.getTime() !== earliestShipped.occurredAt.getTime()
  ) {
    orderData.shippedAt = earliestShipped.occurredAt;
  }
  if (
    latestDelivered &&
    orderDates.receivedAt?.getTime() !== latestDelivered.occurredAt.getTime()
  ) {
    orderData.receivedAt = latestDelivered.occurredAt;
  }
  if (Object.keys(orderData).length > 0) {
    await tx.purchaseOrder.update({ where: { id: orderId }, data: orderData });
  }

  const shipments = await tx.shipment.findMany({ where: { purchaseOrderId: orderId } });
  for (const shipment of shipments) {
    const shipmentTrack = shipment.trackNumber.trim().toUpperCase();
    const relevant = events.filter((event) => {
      const eventTrack = event.trackingNumber.trim().toUpperCase();
      return eventTrack === "" || (shipmentTrack !== "" && eventTrack === shipmentTrack);
    });
    if (relevant.length === 0) continue;
    const shippedEvent = relevant.find((event) => event.status !== "delivered") ?? null;
    const deliveredEvent =
      [...relevant].reverse().find((event) => event.status === "delivered") ?? null;

    const data: Prisma.ShipmentUncheckedUpdateInput = {};
    if (!shipment.carrier.trim()) {
      const carrierEvent = relevant.find((event) => event.carrier);
      if (carrierEvent) data.carrier = carrierEvent.carrier;
    }
    const sentAt = shippedEvent?.occurredAt ?? relevant[0].occurredAt;
    if (shipment.sentAt?.getTime() !== sentAt.getTime()) data.sentAt = sentAt;
    if (deliveredEvent) {
      data.status = "delivered";
      const receivedAt = deliveredEvent.occurredAt;
      if (shipment.receivedAt?.getTime() !== receivedAt.getTime()) {
        data.receivedAt = receivedAt;
      }
      const days = computeDeliveryDays(sentAt, receivedAt);
      if (days !== null) data.deliveryDays = days;
    } else if (shipment.status === "pending") {
      data.status = "in_transit";
    }
    if (Object.keys(data).length > 0) {
      await tx.shipment.update({ where: { id: shipment.id }, data });
    }
  }
}

async function reconcileAllOrderEvents(): Promise<void> {
  const orders = await db.purchaseOrder.findMany({
    where: { deliveryEvents: { some: {} } },
    select: { id: true, shippedAt: true, receivedAt: true },
  });
  for (const order of orders) {
    await db.$transaction(async (tx) => {
      await reconcileOrderInTx(tx, order.id, {
        shippedAt: order.shippedAt,
        receivedAt: order.receivedAt,
      });
    });
  }
}

async function applyParsedMail(
  parsed: ParsedRetailerMail,
  messageId: string,
): Promise<{ outcome: "applied" | "unmatched"; orderId?: string; note: string }> {
  const order = await findOrderForMail(parsed);
  if (!order) {
    return {
      outcome: "unmatched",
      note: `order=${parsed.orderNumber} track=${parsed.trackingNumber}`,
    };
  }

  const dedupeKey = `${messageId}:${parsed.status}:${parsed.trackingNumber}`;

  await db.$transaction(async (tx) => {
    const existingEvent = await tx.orderDeliveryEvent.findUnique({
      where: { dedupeKey },
      select: { id: true },
    });
    if (!existingEvent) {
      await tx.orderDeliveryEvent.create({
        data: {
          purchaseOrderId: order.id,
          source: "email",
          status: parsed.status,
          description: parsed.description,
          trackingNumber: parsed.trackingNumber,
          carrier: parsed.carrier,
          occurredAt: parsed.occurredAt,
          dedupeKey,
        },
      });
    }

    const orderData: Prisma.PurchaseOrderUncheckedUpdateInput = {};
    if (parsed.status === "delivered") {
      if (order.status !== "received" && order.status !== "cancelled") {
        orderData.status = "received";
      }
    } else if (
      order.status === "draft" ||
      order.status === "ordered" ||
      order.status === "paid"
    ) {
      orderData.status = "shipped_to_forwarder";
    }
    if (Object.keys(orderData).length > 0) {
      await tx.purchaseOrder.update({ where: { id: order.id }, data: orderData });
    }

    if (parsed.trackingNumber) {
      const existingShipment = await tx.shipment.findFirst({
        where: { purchaseOrderId: order.id, trackNumber: parsed.trackingNumber },
        orderBy: { createdAt: "desc" },
      });
      if (!existingShipment) {
        await tx.shipment.create({
          data: {
            type: "supplier",
            purchaseOrderId: order.id,
            toWarehouseId: order.warehouseId ?? null,
            trackNumber: parsed.trackingNumber,
            carrier: parsed.carrier,
          },
        });
      } else if (!existingShipment.carrier.trim() && parsed.carrier) {
        await tx.shipment.update({
          where: { id: existingShipment.id },
          data: { carrier: parsed.carrier },
        });
      }
    }

    await reconcileOrderInTx(tx, order.id, {
      shippedAt: order.shippedAt,
      receivedAt: order.receivedAt,
    });
  });

  return { outcome: "applied", orderId: order.id, note: "" };
}

function normalizedMessageId(mail: ParsedMail, source: Buffer | string): string {
  const fromHeader = mail.messageId?.trim();
  if (fromHeader) return fromHeader;
  return `sha256:${createHash("sha256").update(source).digest("hex")}`;
}

async function runSync(config: MailConfig): Promise<MailSyncResult> {
  const result: MailSyncResult = {
    configured: true,
    fetched: 0,
    applied: 0,
    unmatched: 0,
    ignored: 0,
  };

  const daysRaw = Number(process.env.MAIL_SYNC_DAYS ?? "30");
  const days = Number.isFinite(daysRaw) && daysRaw > 0 ? daysRaw : 30;
  let since = new Date(Date.now() - days * DAY_MS);
  const latest = await db.mailMessage.findFirst({
    orderBy: { processedAt: "desc" },
    select: { processedAt: true },
  });
  if (latest) {
    const retryFrom = new Date(latest.processedAt.getTime() - 2 * DAY_MS);
    if (retryFrom > since) since = retryFrom;
  }
  // Не нашедшие заказ письма перепроверяем, пока они в окне поиска.
  const unmatched = await db.mailMessage.findMany({
    where: { outcome: "unmatched" },
    select: { receivedAt: true, processedAt: true },
  });
  for (const item of unmatched) {
    const baseDate = item.receivedAt ?? item.processedAt;
    const retryFrom = new Date(baseDate.getTime() - DAY_MS);
    if (retryFrom < since) since = retryFrom;
  }

  // Приводим даты заказов/отправок к событиям (в т.ч. накопленным ранее).
  try {
    await reconcileAllOrderEvents();
  } catch (error) {
    console.error("reconcileAllOrderEvents", error);
  }

  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: true,
    auth: { user: config.user, pass: config.password },
    logger: false,
  });
  await client.connect();
  try {
    const lock = await client.getMailboxLock(config.mailbox);
    try {
      const uids = new Set<number>();
      // Ящик выделенный: читаем все письма за период и отбираем по
      // содержимому/пересланному отправителю — ручной форвард Gmail
      // приходит от адреса пересылающего, а не от магазина.
      const found = await client.search({ since }, { uid: true });
      if (Array.isArray(found)) {
        for (const uid of found) uids.add(uid);
      }
      const sorted = [...uids].sort((a, b) => a - b).slice(-MAX_MESSAGES_PER_SYNC);

      for (const uid of sorted) {
        const message = await client.fetchOne(
          String(uid),
          { uid: true, source: true },
          { uid: true },
        );
        if (!message || !message.source) continue;
        result.fetched += 1;

        const mail = await simpleParser(message.source);
        const messageId = normalizedMessageId(mail, message.source);
        const already = await db.mailMessage.findUnique({
          where: { messageId },
          select: { id: true, outcome: true },
        });
        // Успешно обработанные/проигнорированные письма не трогаем;
        // unmatched перепроверяем — вдруг у заказа уже появился номер.
        if (already && already.outcome !== "unmatched") continue;

        const base = {
          messageId,
          fromAddress: mail.from?.value?.[0]?.address ?? mail.from?.text ?? "",
          subject: mail.subject ?? "",
          receivedAt: mail.date ?? null,
        };
        const parsed = parseRetailerMail({
          from: mail.from?.text ?? "",
          subject: mail.subject ?? "",
          text: mail.text ?? "",
          html: typeof mail.html === "string" ? mail.html : "",
          date: mail.date ?? null,
        });
        if (!parsed) {
          result.ignored += 1;
          if (already) {
            await db.mailMessage.update({
              where: { id: already.id },
              data: { outcome: "ignored", note: "", processedAt: new Date() },
            });
          } else {
            await db.mailMessage.create({ data: { ...base, outcome: "ignored" } });
          }
          continue;
        }
        try {
          const applied = await applyParsedMail(parsed, messageId);
          if (applied.outcome === "applied") result.applied += 1;
          else result.unmatched += 1;
          const mailData = {
            ...base,
            outcome: applied.outcome,
            note: applied.note,
            purchaseOrderId: applied.orderId ?? null,
          };
          if (already) {
            await db.mailMessage.update({
              where: { id: already.id },
              data: { ...mailData, processedAt: new Date() },
            });
          } else {
            await db.mailMessage.create({ data: mailData });
          }
        } catch (error) {
          result.ignored += 1;
          const note = error instanceof Error ? error.message : "Не удалось обработать письмо";
          if (already) {
            await db.mailMessage.update({
              where: { id: already.id },
              data: { outcome: "ignored", note, processedAt: new Date() },
            });
          } else {
            await db.mailMessage.create({ data: { ...base, outcome: "ignored", note } });
          }
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }

  return result;
}

let lastSyncAt = 0;
let activeSync: Promise<MailSyncResult> | null = null;

function friendlySyncError(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/authentication failed|invalid credentials|LOGIN/i.test(message)) {
    return "Не удалось войти в почту — проверьте GMAIL_USER и GMAIL_APP_PASSWORD.";
  }
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|timeout/i.test(message)) {
    return "Не удалось подключиться к IMAP-серверу почты.";
  }
  return "Не удалось проверить почту: " + (message || "неизвестная ошибка");
}

export async function syncMailInbox(
  options: { force?: boolean } = {},
): Promise<MailSyncResult> {
  const config = mailConfig();
  if (!config) {
    return { configured: false, fetched: 0, applied: 0, unmatched: 0, ignored: 0 };
  }
  const intervalRaw = Number(process.env.MAIL_SYNC_INTERVAL_MS ?? "60000");
  const interval = Number.isFinite(intervalRaw) && intervalRaw >= 0 ? intervalRaw : 60000;
  if (!options.force && Date.now() - lastSyncAt < interval) {
    return {
      configured: true,
      fetched: 0,
      applied: 0,
      unmatched: 0,
      ignored: 0,
      skipped: true,
    };
  }
  if (activeSync) return activeSync;
  activeSync = runSync(config)
    .catch((error) => {
      console.error("syncMailInbox", error);
      return {
        configured: true,
        fetched: 0,
        applied: 0,
        unmatched: 0,
        ignored: 0,
        error: friendlySyncError(error),
      };
    })
    .finally(() => {
      activeSync = null;
      lastSyncAt = Date.now();
    });
  return activeSync;
}
