// Согласование дат заказа и отправок с накопленными событиями доставки.

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { computeDeliveryDays } from "@/lib/shipments";

/**
 * Согласует даты заказа и отправок с накопленными событиями доставки:
 * самая ранняя не-delivered событие → shippedAt/sentAt,
 * последнее delivered → receivedAt и deliveryDays. События без трека
 * относятся к отправке заказа, события других треков не учитываются.
 */
export async function reconcileOrderInTx(
  tx: Prisma.TransactionClient,
  orderId: string,
  orderDates: { status: string; shippedAt: Date | null; receivedAt: Date | null },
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
  if (latestDelivered) {
    if (orderDates.receivedAt?.getTime() !== latestDelivered.occurredAt.getTime()) {
      orderData.receivedAt = latestDelivered.occurredAt;
    }
    if (orderDates.status !== "received" && orderDates.status !== "cancelled") {
      orderData.status = "received";
    }
  } else if (
    earliestShipped &&
    (orderDates.status === "draft" ||
      orderDates.status === "ordered" ||
      orderDates.status === "paid")
  ) {
    orderData.status = "shipped_to_forwarder";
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

export async function reconcileAllOrderEvents(): Promise<void> {
  const orders = await db.purchaseOrder.findMany({
    where: { deliveryEvents: { some: {} } },
    select: { id: true, status: true, shippedAt: true, receivedAt: true },
  });
  for (const order of orders) {
    await db.$transaction(async (tx) => {
      await reconcileOrderInTx(tx, order.id, {
        status: order.status,
        shippedAt: order.shippedAt,
        receivedAt: order.receivedAt,
      });
    });
  }
}

