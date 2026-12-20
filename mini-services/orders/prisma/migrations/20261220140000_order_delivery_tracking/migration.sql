-- AlterTable: стоимость и оплата доставки, трек-номер
ALTER TABLE "Order" ADD COLUMN "deliveryCost" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN "deliveryPaidAmount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN "trackNumber" TEXT NOT NULL DEFAULT '';
